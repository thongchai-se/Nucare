"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { IdCard, ImagePlus, Loader2, LockKeyhole, PencilLine, Phone, Trash2 } from "lucide-react";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AccountAvatar } from "@/components/student/student-account-menu";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useAuth } from "@/context/auth.context";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { getNameInitials } from "@/lib/name-prefix";
import { formatOfficeRoom } from "@/lib/office-room";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { canManageStaffProfile, getAssignedRoles, hasRole, roleLabelMap } from "@/lib/roles";
import { readFileAsDataUrl } from "@/lib/site-media-api";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_CARD } from "@/lib/ui-classes";

type AccountProfile = { name: string; phone: string | null; image: string | null; officeRoom?: string | null };
type EditableField = "contact" | "photo";
const OFFICE_ROOM_MAX = 120;
const profilePhoneSchema = z.string().trim().max(32).refine((value) =>
  !value || (/^[0-9()\s-]+$/u.test(value) && /^0\d{8,9}$/.test(value.replace(/\D/g, ""))),
  "กรอกเบอร์โทรไทย 9–10 หลัก ขึ้นต้นด้วย 0",
);
const fieldClass = "h-11 w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700";
const inputImageTypes = ["image/jpeg", "image/png", "image/webp"];
const controlFocus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";
const photoAction = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-start text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 motion-reduce:transition-none";
const detailRow = "grid gap-1.5 py-3.5 sm:grid-cols-[minmax(8rem,0.65fr)_minmax(0,1.35fr)] sm:gap-4";
/** แถวเบอร์และห้องพักจองความสูงเท่าช่องกรอกไว้ตั้งแต่โหมดดู หน้าจึงไม่เลื่อนตอนสลับไปแก้ไข */
const contactRow = "grid gap-1 py-2 sm:grid-cols-[minmax(8rem,0.65fr)_minmax(0,1.35fr)] sm:items-center sm:gap-4 sm:py-1";
const detailHeading = "flex items-center gap-2.5 text-base font-semibold leading-6 text-slate-900";

/** ย่อและจัดรูปเป็นสี่เหลี่ยมจัตุรัสก่อนส่ง พร้อมลบข้อมูลประกอบของไฟล์ต้นฉบับ */
async function prepareAvatar(file: File): Promise<string> {
  if (!inputImageTypes.includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error("เลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB");
  }
  const image = new Image();
  image.src = await readFileAsDataUrl(file);
  await image.decode();
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(384, side);
  const context = canvas.getContext("2d");
  if (!context || side === 0) throw new Error("เปิดรูปที่เลือกไม่ได้");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}

export function AccountProfileSettings({ isStudent = false }: { isStudent?: boolean }) {
  const { user, refreshAuth } = useAuth();
  const canEdit = isStudent ? hasRole(user, "STUDENT") : canManageStaffProfile(user);
  const { pushToast } = useDashboardToast();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [phone, setPhone] = useState("");
  const [officeRoom, setOfficeRoom] = useState("");
  const [avatar, setAvatar] = useState<string>();
  const [error, setError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [retrieval, setRetrieval] = useState(0);
  const [savingField, setSavingField] = useState<EditableField | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [editingContact, setEditingContact] = useState(false);
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const [removePhotoOpen, setRemovePhotoOpen] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const photoButton = useRef<HTMLButtonElement>(null);
  const photoMenu = useRef<HTMLDivElement>(null);
  const phoneId = useId();
  const officeRoomId = useId();
  const photoMenuId = useId();
  const restoreFocus = useRef(false);
  const saving = savingField !== null;
  const busy = saving || preparing;

  useEffect(() => {
    if (!photoMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !photoMenu.current?.contains(event.target)) setPhotoMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [photoMenuOpen]);

  useEffect(() => {
    if (editingContact) {
      phoneInput.current?.focus({ preventScroll: true });
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      editButton.current?.focus({ preventScroll: true });
    }
  }, [editingContact]);

  useEffect(() => {
    if (!canEdit) return;
    const controller = new AbortController();
    void api.get<AccountProfile>("/api/auth/profile", { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setProfile(data);
      setPhone(data.phone ?? "");
      setOfficeRoom(data.officeRoom ?? "");
    }).catch((err) => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, "โหลดโปรไฟล์ไม่สำเร็จ"));
    });
    return () => controller.abort();
  }, [canEdit, retrieval]);

  const shownImage = avatar ?? profile?.image ?? null;
  const hasPhotoChange = avatar !== undefined;
  const hasPhoneChange = !!profile && phone.trim() !== (profile.phone ?? "");
  const hasRoomChange = !!profile && officeRoom.trim() !== (profile.officeRoom ?? "");
  const hasContactChange = hasPhoneChange || hasRoomChange;

  const closePhotoMenu = () => {
    setPhotoMenuOpen(false);
    photoButton.current?.focus({ preventScroll: true });
  };

  const chooseAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setPhotoError("");
    setPreparing(true);
    try {
      setAvatar(await prepareAvatar(file));
    } catch (err) {
      setPhotoError(err instanceof Error && !(err instanceof DOMException) ? err.message : "เปิดรูปที่เลือกไม่ได้");
    } finally {
      setPreparing(false);
    }
  };

  /** ส่งเฉพาะข้อมูลในส่วนที่กดบันทึก เพื่อเก็บข้อมูลที่กำลังแก้ในส่วนอื่นไว้ */
  const save = async (field: EditableField, imageDataUrl: string | null | undefined = avatar) => {
    const savingPhoto = field === "photo";
    const removingPhoto = savingPhoto && imageDataUrl === null;
    if (!profile || busy) return;
    if (savingPhoto ? imageDataUrl === undefined : !editingContact || !hasContactChange) return;

    const setSaveError = savingPhoto ? setPhotoError : setError;
    const parsed = profilePhoneSchema.safeParse(!savingPhoto && hasPhoneChange ? phone : "");
    if (!parsed.success) {
      setSaveError(parsed.error.issues[0].message);
      return;
    }
    setSaveError("");
    setSavingField(field);
    try {
      const update = savingPhoto ? { imageDataUrl } : {
        ...(hasPhoneChange ? { phone: parsed.data } : {}),
        ...(hasRoomChange ? { officeRoom: officeRoom.trim() } : {}),
      };
      const { data } = await api.patch<AccountProfile>("/api/auth/profile", update);
      setProfile(data);
      await refreshAuth();
      if (savingPhoto) {
        setAvatar(undefined);
        if (!removingPhoto) photoButton.current?.focus({ preventScroll: true });
      } else {
        setPhone(data.phone ?? "");
        setOfficeRoom(data.officeRoom ?? "");
        setEditingContact(false);
      }
      const title = removingPhoto ? "ลบรูปโปรไฟล์แล้ว" : savingPhoto ? "บันทึกรูปโปรไฟล์แล้ว" : "บันทึกข้อมูลติดต่อแล้ว";
      pushToast({ title, tone: "success" });
    } catch (err) {
      setSaveError(getApiErrorMessage(err, removingPhoto ? "ลบรูปโปรไฟล์ไม่สำเร็จ" : "บันทึกโปรไฟล์ไม่สำเร็จ"));
    } finally {
      if (removingPhoto) setRemovePhotoOpen(false);
      setSavingField(null);
    }
  };

  if (!user || !canEdit) return null;

  const loadState = !profile ? (
    error ? (
      <>
        <InlineAlert>{error}</InlineAlert>
        <div className="mt-4 flex justify-center">
          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => { setError(""); setRetrieval((count) => count + 1); }}>ลองใหม่</button>
        </div>
      </>
    ) : <InlineLoader variant="form" label="กำลังโหลดโปรไฟล์" />
  ) : null;

  const photoForm = profile ? (
    <form
      onSubmit={(event) => { event.preventDefault(); void save("photo"); }}
      aria-busy={preparing || savingField === "photo"}
      className={isStudent
        ? "min-w-0 rounded-xl bg-slate-50 p-4"
        : "min-w-0 border-b border-slate-200 bg-slate-50 px-5 py-6 sm:px-7 lg:border-b-0 lg:border-r lg:px-6 lg:py-9"}
    >
      <div className={`flex min-w-0 items-center gap-4 ${isStudent ? "" : "lg:flex-col lg:gap-5 lg:text-center"}`}>
        <div
          ref={photoMenu}
          className="relative shrink-0"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setPhotoMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !photoMenuOpen) return;
            event.stopPropagation();
            closePhotoMenu();
          }}
        >
          <AccountAvatar
            image={shownImage}
            initials={getNameInitials(profile.name)}
            className={`size-16 text-xl ring-1 ring-slate-200 ring-offset-4 ring-offset-white sm:size-20 ${isStudent ? "" : "lg:size-28 lg:text-3xl"}`}
          />
          <input ref={fileInput} type="file" accept={inputImageTypes.join(",")} onChange={chooseAvatar} disabled={busy} hidden />
          <button
            ref={photoButton}
            type="button"
            aria-label="จัดการรูปโปรไฟล์"
            aria-disabled={busy}
            aria-expanded={photoMenuOpen}
            aria-controls={photoMenuId}
            onClick={() => { if (!busy) setPhotoMenuOpen((open) => !open); }}
            className={"group absolute -bottom-2 -right-2 grid size-11 place-items-center rounded-full " + controlFocus}
          >
            <span className="grid size-8 place-items-center rounded-full bg-[#0057A8] text-white ring-2 ring-white motion-safe:transition-colors group-hover:bg-[#00468a] group-aria-expanded:bg-[#00468a] group-aria-disabled:opacity-60">
              {preparing ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <PencilLine className="size-4" aria-hidden="true" />}
            </span>
          </button>
          <div id={photoMenuId} hidden={!photoMenuOpen} className="absolute left-0 top-full z-20 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
            <button
              type="button"
              className={`${photoAction} text-slate-800 hover:bg-slate-50 focus-visible:outline-blue-700`}
              onClick={() => {
                closePhotoMenu();
                fileInput.current?.click();
              }}
            >
              <ImagePlus className="size-4 shrink-0 text-blue-800" aria-hidden />
              {profile.image ? "เปลี่ยนรูปโปรไฟล์" : "เพิ่มรูปโปรไฟล์"}
            </button>
            {profile.image ? (
              <button
                type="button"
                className={`${photoAction} text-red-700 hover:bg-red-50 focus-visible:outline-red-700`}
                onClick={() => {
                  closePhotoMenu();
                  setRemovePhotoOpen(true);
                }}
              >
                <Trash2 className="size-4 shrink-0" aria-hidden />
                ลบรูปโปรไฟล์
              </button>
            ) : null}
          </div>
        </div>
        <div className="min-w-0">
          {isStudent ? (
            <>
              <p className="break-words text-lg font-semibold leading-snug text-slate-950">{profile.name}</p>
              <p className="mt-1 text-sm leading-5 text-slate-600">ติดต่อผู้ดูแลระบบเพื่อแก้ชื่อ</p>
            </>
          ) : (
            <>
              <h2 className="break-words font-display text-xl font-semibold leading-snug text-slate-950 xl:text-2xl">{profile.name}</h2>
              <ul aria-label="บทบาทของบัญชี" className="mt-2.5 flex flex-wrap gap-1.5 lg:justify-center">
                {getAssignedRoles(user).map((role) => (
                  <li key={role} className="max-w-full break-words rounded-full bg-[#0057A8]/10 px-2.5 py-1 text-xs font-semibold leading-5 text-[#004987]">
                    {roleLabelMap[role]}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {photoError ? <InlineAlert className="mt-4">{photoError}</InlineAlert> : null}
      {hasPhotoChange ? (
        <div className="mt-5 flex flex-wrap justify-center gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            className={UI_BUTTON_SECONDARY + " min-h-11 " + controlFocus}
            disabled={busy}
            onClick={() => {
              setAvatar(undefined);
              setPhotoError("");
              photoButton.current?.focus({ preventScroll: true });
            }}
          >ยกเลิก</button>
          <button type="submit" className={UI_BUTTON_PRIMARY + " min-h-11 " + controlFocus} disabled={busy}>
            {savingField === "photo" ? "กำลังบันทึก…" : "บันทึกรูป"}
          </button>
        </div>
      ) : null}
      <ConfirmDialog
        open={removePhotoOpen}
        focusCancel
        loading={savingField === "photo"}
        title="ลบรูปโปรไฟล์?"
        description="ระบบจะแสดงอักษรย่อแทนรูปโปรไฟล์"
        confirmLabel="ลบรูป"
        onCancel={() => setRemovePhotoOpen(false)}
        onConfirm={() => void save("photo", null)}
      />
    </form>
  ) : null;

  if (isStudent) {
    return <div className="mb-3 mt-5">{photoForm ?? loadState}</div>;
  }

  const phoneHref = phoneTelHref(profile?.phone);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold leading-snug text-slate-900">โปรไฟล์</h1>
        <p className="mt-1 text-sm leading-6 text-slate-600">ข้อมูลบัญชีและช่องทางติดต่อสำหรับการให้คำปรึกษา</p>
      </header>

      {!profile ? <div className={UI_CARD + " p-5 sm:p-6"}>{loadState}</div> : (
        <div className={UI_CARD + " grid min-w-0 overflow-hidden lg:grid-cols-[minmax(17rem,0.83fr)_minmax(0,2fr)]"}>
          {photoForm}

          <div className="min-w-0 px-5 sm:px-7 lg:px-8">
            <section className="py-5 sm:py-6">
              <h3 className={detailHeading}>
                <IdCard className="size-5 shrink-0 text-[#0057A8]" aria-hidden="true" />
                ข้อมูลบัญชี
              </h3>
              <dl className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                <div className={detailRow}>
                  <dt className="text-slate-600">อีเมล</dt>
                  <dd className="min-w-0 break-words font-medium text-slate-950">{user.email || "ยังไม่ได้ระบุ"}</dd>
                </div>
                {user.employeeId ? (
                  <div className={detailRow}>
                    <dt className="text-slate-600">รหัสบุคลากร</dt>
                    <dd className="min-w-0 break-words font-medium tabular-nums text-slate-950">{user.employeeId}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="flex items-start gap-2 text-sm leading-6 text-slate-600">
                <LockKeyhole className="mt-1 size-3.5 shrink-0 text-slate-600" aria-hidden="true" />
                ติดต่อผู้ดูแลระบบเพื่อแก้ชื่อ
              </p>
            </section>

            <form onSubmit={(event) => { event.preventDefault(); void save("contact"); }} aria-busy={savingField === "contact"} className="border-t border-slate-200 py-5 sm:py-6">
              <span role="status" className="sr-only">{savingField === "contact" ? "กำลังบันทึก" : ""}</span>
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
                <h3 className={detailHeading}>
                  <Phone className="size-5 shrink-0 text-[#0057A8]" aria-hidden="true" />
                  ช่องทางติดต่อ
                </h3>
                {/* ความกว้างขั้นต่ำเท่ากันทั้งสองโหมด เพื่อให้ตัดบรรทัดที่ขนาดจอเดียวกัน */}
                <div className="flex min-w-[9.5rem] grow justify-end gap-2">
                  {editingContact ? (
                    <>
                      <button type="button" className={UI_BUTTON_SECONDARY + " min-h-11 !px-4 " + controlFocus} disabled={savingField === "contact"} onClick={() => {
                        setError("");
                        setEditingContact(false);
                      }}>ยกเลิก</button>
                      <button type="submit" className={UI_BUTTON_PRIMARY + " relative min-h-11 !px-4 " + controlFocus} disabled={!hasContactChange || busy}>
                        <span className={savingField === "contact" ? "opacity-0" : undefined}>บันทึก</span>
                        {savingField === "contact" ? <Loader2 className="absolute size-4 animate-spin" aria-hidden="true" /> : null}
                      </button>
                    </>
                  ) : (
                    <button
                      ref={editButton}
                      type="button"
                      className={UI_BUTTON_SECONDARY + " min-h-11 shrink-0 " + controlFocus}
                      onClick={() => {
                        setPhone(profile.phone ?? "");
                        setOfficeRoom(profile.officeRoom ?? "");
                        setError("");
                        restoreFocus.current = true;
                        setEditingContact(true);
                      }}
                    >
                      <PencilLine className="size-4" aria-hidden="true" />
                      แก้ไขข้อมูลติดต่อ
                    </button>
                  )}
                </div>
              </div>
              <dl className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                <div className={contactRow}>
                  <dt className="text-sm text-slate-600">
                    {editingContact ? <label htmlFor={phoneId}>เบอร์ที่แชร์ให้นักศึกษา</label> : "เบอร์ที่แชร์ให้นักศึกษา"}
                  </dt>
                  <dd className="flex min-h-11 min-w-0 items-center">
                    {editingContact ? (
                      <input
                        ref={phoneInput}
                        id={phoneId}
                        className={fieldClass}
                        type="tel"
                        autoComplete="tel"
                        maxLength={32}
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        disabled={savingField === "contact"}
                      />
                    ) : phoneHref ? (
                      <a href={phoneHref} className={"inline-block rounded text-base font-semibold tabular-nums text-[#0057A8] underline-offset-4 hover:underline " + controlFocus}>
                        {formatThaiPhoneDisplay(profile.phone)}
                      </a>
                    ) : <span className="text-sm text-slate-700">ยังไม่ได้ระบุเบอร์</span>}
                  </dd>
                </div>
                <div className={contactRow}>
                  <dt className="text-sm text-slate-600">
                    {editingContact ? <label htmlFor={officeRoomId}>ห้องพักอาจารย์</label> : "ห้องพักอาจารย์"}
                  </dt>
                  <dd className="flex min-h-11 min-w-0 items-center">
                    {editingContact ? (
                      <input
                        id={officeRoomId}
                        className={fieldClass}
                        type="text"
                        autoComplete="off"
                        maxLength={OFFICE_ROOM_MAX}
                        placeholder="เช่น 6504/1"
                        value={officeRoom}
                        onChange={(event) => setOfficeRoom(event.target.value)}
                        disabled={savingField === "contact"}
                      />
                    ) : <span className={`min-w-0 break-words ${profile.officeRoom ? "text-base font-semibold text-slate-950" : "text-sm text-slate-700"}`}>{formatOfficeRoom(profile.officeRoom) ?? "ยังไม่ได้ระบุห้อง"}</span>}
                  </dd>
                </div>
              </dl>
              <p className="max-w-prose text-sm leading-6 text-slate-600">นักศึกษาเห็นเบอร์และห้องนี้เมื่อมีชื่อคุณในรายชื่อผู้ให้คำปรึกษา แชท AI จะแสดงเบอร์นี้ด้วยเมื่อพบข้อความเสี่ยงสูง</p>
              {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
