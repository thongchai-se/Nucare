import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf40AAAAASUVORK5CYII=";
const articleContent = [
  { tag: "h2", style: { textAlign: "center" }, children: ["ข่าวกิจกรรม"] },
  { tag: "ol", children: [{ tag: "li", children: ["ย่อหน้าทดสอบ"] }] },
];

type MediaItem = { id: string; title: string; articleContent: unknown; imageUrl: string };

test("ฝ่ายพัฒนานักศึกษาเผยแพร่ แก้ไข และลบบทความของภาพหน้าแรก และบันทึกคลิปโดยเว้นชื่อ", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  const uploadRoot = await mkdtemp(path.join(tmpdir(), "nucare-site-media-test-"));
  process.env.UPLOADS_DIR = uploadRoot;
  t.after(async () => {
    assert.equal(path.dirname(uploadRoot), path.resolve(tmpdir()));
    await rm(uploadRoot, { recursive: true, force: true });
  });
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const http = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  const media: MediaItem[] = [];
  t.after(async () => {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.siteMediaItem.deleteMany({ where: { id: { in: media.map(({ id }) => id) } } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: userIds } } }),
        prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(http, "listening");
  const address = http.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const request = (path: string, cookie = "", body?: unknown, method = body === undefined ? "GET" : "POST") =>
    fetch(baseUrl + path, {
      method,
      headers: { cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const password = "Site-media-test-only-fixture";
  const hashedPassword = await bcrypt.hash(password, 4);
  const loginFixture = async (role: Role) => {
    const email = `${randomUUID()}@test.invalid`;
    const user = await prisma.user.create({
      data: { role, name: "Site media integration fixture", email, password: hashedPassword },
      select: { id: true },
    });
    userIds.push(user.id);
    const response = await request("/api/auth/login", "", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const development = await loginFixture(Role.STUDENT_DEVELOPMENT);
  const student = await loginFixture(Role.STUDENT);
  const adminOnly = await loginFixture(Role.ADMIN);
  const managedPath = "/api/student-development/site-media";
  const publicPath = "/api/site-media?slot=HOME_GALLERY";
  const draft = { slot: "HOME_GALLERY", imageDataUrl: png, articleContent };
  assert.equal((await request(managedPath)).status, 401);
  assert.equal((await request(managedPath, student, draft)).status, 403);
  assert.equal((await request(managedPath, adminOnly, draft)).status, 403);
  assert.equal((await request("/api/admin/site-media", adminOnly)).status, 404);
  assert.equal((await request(managedPath, development, {
    ...draft, articleContent: [{ tag: "img", photoId: 1 }],
  })).status, 400);

  const createGallery = await request(managedPath, development, draft);
  assert.equal(createGallery.status, 201);
  const { item: gallery } = await createGallery.json() as { item: MediaItem };
  media.push(gallery);
  const galleryFilename = gallery.imageUrl.split("/").at(-1)!;
  assert.match(galleryFilename, /^gallery-\d{8}-[a-f0-9]{20}\.png$/);
  const date = galleryFilename.split("-")[1];
  const pngBytes = Buffer.from(png.split(",")[1], "base64");
  assert.deepEqual(await readFile(path.join(uploadRoot, "site-media", "gallery", date.slice(0, 4), date.slice(4, 6), galleryFilename)), pngBytes);
  assert.deepEqual(Buffer.from(await (await request(gallery.imageUrl)).arrayBuffer()), pngBytes);
  await writeFile(path.join(uploadRoot, "site-media", "legacy.png"), pngBytes);
  assert.deepEqual(Buffer.from(await (await request("/api/uploads/site-media/legacy.png")).arrayBuffer()), pngBytes);
  const getPublicPicture = async () => {
    const response = await request(publicPath);
    assert.equal(response.status, 200);
    const { items } = await response.json() as { items: MediaItem[] };
    const item = items.find(({ id }) => id === gallery.id);
    assert.ok(item);
    return item;
  };
  const published = await getPublicPicture();
  assert.equal(published.title, "");
  assert.deepEqual(published.articleContent, articleContent);
  const galleryManagedPath = `${managedPath}/${gallery.id}`;
  assert.equal((await request(galleryManagedPath, development, { title: "ภาพกิจกรรม" }, "PUT")).status, 200);
  const renamed = await getPublicPicture();
  assert.equal(renamed.title, "ภาพกิจกรรม");
  assert.deepEqual(renamed.articleContent, articleContent);
  assert.equal((await request(galleryManagedPath, development, { title: "", articleContent: null }, "PUT")).status, 200);
  const cleared = await getPublicPicture();
  assert.equal(cleared.title, "");
  assert.equal(cleared.articleContent, null);

  const createVideo = await request(managedPath, development, {
    slot: "HOME_VIDEO", href: "https://youtu.be/dQw4w9WgXcQ",
  });
  assert.equal(createVideo.status, 201);
  const { item: video } = await createVideo.json() as { item: MediaItem };
  media.push(video);
  assert.equal(video.title, "");
  assert.equal((await request(`${managedPath}/${video.id}`, development, { articleContent }, "PUT")).status, 400);

  // กิจกรรมล่าสุดต้องตรงกับหกรายการแรกในคลัง และไม่รวมฉบับซ่อน
  for (let index = 0; index < 7; index++) {
    const response = await request(managedPath, development, { ...draft, title: String(index), isActive: index !== 6 });
    assert.equal(response.status, 201);
    media.push((await response.json()).item);
  }
  const readItems = async (path: string, cookie = "") => {
    const response = await request(path, cookie);
    assert.equal(response.status, 200);
    return (await response.json()).items as MediaItem[];
  };
  const activities = await readItems(publicPath);
  const preview = await readItems(publicPath + "&view=home");
  assert.equal(preview.length, 6);
  assert.deepEqual(preview, activities.slice(0, 6));
  assert.equal(preview[0].title, "5");
  assert.ok(!activities.some(({ id }) => id === media.at(-1)?.id));
  const managedActivities = await readItems(`${managedPath}?slot=HOME_GALLERY&includeInactive=1`, development);
  const desiredActivityOrder = managedActivities.map(({ id }) => id).reverse();
  const reordered = await request(`${managedPath}/reorder`, development, {
    slot: "HOME_GALLERY",
    orderedIds: desiredActivityOrder,
  }, "PUT");
  assert.equal(reordered.status, 200);
  const reorderedActivities = await readItems(publicPath);
  assert.deepEqual(
    reorderedActivities.map(({ id }) => id),
    desiredActivityOrder.filter((id) => id !== media.at(-1)?.id),
  );
  assert.deepEqual(
    (await readItems(publicPath + "&view=home")).map(({ id }) => id),
    reorderedActivities.slice(0, 6).map(({ id }) => id),
  );

  const more = await request(managedPath, development, {
    slot: "HOME_VIDEO", title: "คลิปแนะนำ", href: "https://youtu.be/dQw4w9WgXcQ", tag: "แนะนำบริการ",
  });
  assert.equal(more.status, 201);
  const featured = (await more.json()).item;
  media.push(featured);
  const videosPath = "/api/site-media?slot=HOME_VIDEO";
  const videos = await readItems(videosPath);
  assert.ok(videos.some(({ id }) => id === video.id));
  assert.equal((await request(managedPath + "/reorder", development, {
    slot: "HOME_VIDEO", orderedIds: [featured.id, ...videos.filter(({ id }) => id !== featured.id).map(({ id }) => id)],
  }, "PUT")).status, 200);
  const featuredItems = await readItems(videosPath + "&view=home");
  assert.deepEqual(featuredItems.map(({ id }) => id), [featured.id]);
  assert.equal((featuredItems[0] as MediaItem & { tag: string }).tag, "แนะนำบริการ");
  assert.equal((await request(videosPath + "&includeInactive=1")).status, 400);

  const publicAlbum = `/api/site-media/${gallery.id}/photos`;
  const managedAlbum = `${galleryManagedPath}/photos`;
  const photoBody = { imageDataUrl: png };
  assert.equal((await request(publicAlbum)).status, 200);
  assert.equal((await request(managedAlbum, student, photoBody)).status, 403);
  assert.equal((await request(managedAlbum, adminOnly, photoBody)).status, 403);
  assert.equal((await request(managedAlbum, development, { imageDataUrl: "bad" })).status, 400);
  const firstUpload = await request(managedAlbum, development, photoBody);
  assert.equal(firstUpload.status, 201);
  const { photoId: firstPhoto } = await firstUpload.json() as { photoId: number };
  const storedPhoto = await prisma.activityPhoto.findUniqueOrThrow({ where: { id: firstPhoto } });
  assert.equal(storedPhoto.content.length, 0);
  const [activityFolder] = await readdir(path.join(uploadRoot, "activity-photos"));
  const photoFilename = `activity-${firstPhoto}-${storedPhoto.digest.slice(0, 16)}.png`;
  assert.deepEqual(await readFile(path.join(uploadRoot, "activity-photos", activityFolder, photoFilename)), pngBytes);
  const duplicateUpload = await request(managedAlbum, development, photoBody);
  assert.equal(duplicateUpload.status, 200);
  assert.equal((await duplicateUpload.json()).photoId, firstPhoto);
  assert.equal((await request(`${managedPath}/${video.id}/photos`, development, photoBody)).status, 404);
  const { photos } = await (await request(publicAlbum)).json() as { photos: { id: number; caption: string }[] };
  assert.equal(photos.length, 1);
  assert.equal(photos[0].id, firstPhoto);
  const secondPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const otherImage = { imageDataUrl: secondPng };
  const secondUpload = await request(managedAlbum, development, otherImage);
  assert.equal(secondUpload.status, 201);
  const { photoId: secondPhoto } = await secondUpload.json() as { photoId: number };
  const ordered = (await (await request(publicAlbum)).json()).photos as { id: number }[];
  assert.equal(ordered.length, 2);
  assert.equal(ordered[0].id, firstPhoto);
  assert.equal(ordered[1].id, secondPhoto);
  assert.equal((await request(`/api/student-development/site-media/${preview[0].id}/photos/${firstPhoto}`, development, undefined, "DELETE")).status, 404);

  const inlinePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const inlineArticle = [
    { tag: "p", children: ["ข้อความก่อนภาพ"] },
    { tag: "img", photoId: firstPhoto },
    { tag: "img", photoId: secondPhoto },
    { tag: "img", imageDataUrl: inlinePng, altText: "โปสเตอร์กิจกรรม" },
    { tag: "p", children: ["ข้อความหลังภาพ"] },
  ];
  assert.equal((await request(galleryManagedPath, development, { articleContent: inlineArticle }, "PUT")).status, 200);
  const savedArticle = await getPublicPicture();
  const persistedArticle = savedArticle.articleContent as {
    tag: string; children?: unknown[]; photoId?: number; altText?: string;
  }[];
  const savedPhotoId = persistedArticle.find((node) => node.altText === "โปสเตอร์กิจกรรม")?.photoId;
  assert.ok(savedPhotoId);
  assert.deepEqual(persistedArticle, [
    { tag: "p", children: ["ข้อความก่อนภาพ"] },
    { tag: "img", photoId: firstPhoto },
    { tag: "img", photoId: secondPhoto },
    { tag: "img", photoId: savedPhotoId, altText: "โปสเตอร์กิจกรรม" },
    { tag: "p", children: ["ข้อความหลังภาพ"] },
  ]);
  assert.equal((await request(`${managedPath}/${media[2].id}`, development, {
    articleContent: savedArticle.articleContent,
  }, "PUT")).status, 400);
  assert.equal((await request(`${managedAlbum}/${savedPhotoId}`, development, undefined, "DELETE")).status, 409);

  assert.equal((await request(`${managedAlbum}/${firstPhoto}`, development, { caption: "ภาพกิจกรรม" }, "PATCH")).status, 204);
  assert.equal((await (await request(publicAlbum)).json()).photos[0].caption, "ภาพกิจกรรม");
  const file = await request(`${publicAlbum}/${firstPhoto}`);
  assert.equal(file.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(png.split(",")[1], "base64"));
  const legacyPhoto = await prisma.activityPhoto.create({
    data: { activityId: gallery.id, digest: "a".repeat(64), mime: "image/png", content: new Uint8Array(pngBytes) },
  });
  assert.deepEqual(Buffer.from(await (await request(`${publicAlbum}/${legacyPhoto.id}`)).arrayBuffer()), pngBytes);
  await prisma.activityPhoto.delete({ where: { id: legacyPhoto.id } });
  const articleWithoutImage = [
    { tag: "p", children: ["ข้อความก่อนภาพ"] },
    { tag: "img", photoId: firstPhoto },
    { tag: "img", photoId: secondPhoto },
    { tag: "p", children: ["ข้อความหลังภาพ"] },
  ];
  assert.equal((await request(galleryManagedPath, development, {
    articleContent: articleWithoutImage,
  }, "PUT")).status, 200);
  assert.deepEqual((await getPublicPicture()).articleContent, articleWithoutImage);
  assert.equal((await request(`${managedAlbum}/${savedPhotoId}`, development)).status, 404);
  const hidden = await request(galleryManagedPath, development, { isActive: false }, "PUT");
  assert.equal(hidden.status, 200);
  assert.equal((await request(publicAlbum)).status, 404);
  assert.equal((await request(`${publicAlbum}/${firstPhoto}`)).status, 404);
  assert.equal((await request(`${managedAlbum}/${firstPhoto}`, development)).status, 200);
  assert.equal((await request(galleryManagedPath, development, { articleContent: null }, "PUT")).status, 200);
  assert.equal((await request(`${publicAlbum}/${savedPhotoId}`)).status, 404);
  assert.equal((await request(`${managedAlbum}/${firstPhoto}`, development)).status, 404);
  assert.equal((await request(`${managedAlbum}/${secondPhoto}`, development)).status, 404);
  assert.deepEqual((await (await request(managedAlbum, development)).json()).photos, []);
  assert.equal((await request(managedAlbum, development, photoBody)).status, 201);
  assert.equal((await request(galleryManagedPath, development, undefined, "DELETE")).status, 200);
  assert.equal(await prisma.activityPhoto.count({ where: { activityId: gallery.id } }), 0);
});
