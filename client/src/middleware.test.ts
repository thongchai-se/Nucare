import assert from "node:assert/strict";
import { it } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

it("redirects protected routes to the configured public HTTPS origin from an HTTP upstream", (t) => {
  const previous = process.env.NEXT_PUBLIC_SITE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = previous;
  });
  process.env.NEXT_PUBLIC_SITE_URL = "https://app.example.invalid";
  const response = middleware(new NextRequest("http://localhost:3000/student/assessment"));
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "https://app.example.invalid/?auth=login&next=%2Fstudent%2Fassessment");
});

it("lets public pages and a protected page with a refresh cookie continue", () => {
  for (const request of [
    new NextRequest("https://app.example.invalid/"),
    new NextRequest("https://app.example.invalid/admin", { headers: { Cookie: "refreshToken=fixture" } }),
  ]) {
    assert.equal(middleware(request).headers.get("x-middleware-next"), "1");
  }
});

it("keeps the destination query while omitting the internal Next.js transport parameter", () => {
  const response = middleware(new NextRequest("https://app.example.invalid/student/chat?persona=friend&_rsc=preview"));
  const login = new URL(response.headers.get("location")!);
  assert.equal(login.searchParams.get("auth"), "login");
  assert.equal(login.searchParams.get("next"), "/student/chat?persona=friend");
});
