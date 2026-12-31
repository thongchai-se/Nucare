"use client";

import type { FormEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { Edit3, Loader2 } from "lucide-react";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { RoleToast } from "@/components/role-toast";
import { StudentFeatureHero } from "@/components/student/student-feature-hero";
import { StudentPrivacyPanel } from "@/components/student/student-privacy-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { StudentPageShell } from "@/components/student-page-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuth } from "@/context/auth.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { facultyFullName } from "@/lib/brand";
import { formatThaiDate } from "@/lib/student-dashboard";
import type { User } from "@/types/auth";

type StudentProfileContentProps = {
  identifier: string;
  user: User;
};

const panelClassName = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const sectionTitleClassName = "font-display text-xl font-medium text-slate-950 sm:text-[1.7rem] sm:leading-8";
const secondaryButtonClassName = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-[#0057a8] transition-colors hover:border-[#0057a8] hover:bg-blue-50 disabled:opacity-60";

function StudentProfileContent({ identifier, user }: StudentProfileContentProps) {
  const { refreshAuth } = useAuth();
  const studentDetails = [
    { label: "รหัสนักศึกษา", value: user.studentId ? identifier : "—" },
    { label: "ชั้นปี", value: user.studyYear ? `ปีที่ ${user.studyYear}` : "—" },
    { label: "เซค", value: user.section?.trim() || "—" },
    ...(user.program ? [{ label: "หลักสูตร", value: user.program }] : []),
  ];
  const updatedAtLabel = formatThaiDate(user.updatedAt);
  const [phone, setPhone] = useState(user.phone || "");
  const [guardianPhone, setGuardianPhone] = useState(user.guardianPhone || "");
  const [editingContacts, setEditingContacts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);

  useEffect(() => {
    if (!editingContacts && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButtonRef.current?.focus();
    }
  }, [editingContacts]);

  const openContactEditor = () => {
    setPhone(user.phone || "");
    setGuardianPhone(user.guardianPhone || "");
    setError("");
    setSuccess("");
    restoreEditFocus.current = true;
    setEditingContacts(true);
  };

  const cancelContactEditor = () => {
    if (saving) {
      return;
    }
    setError("");
    setEditingContacts(false);
  };

  const handleSaveContacts = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingContacts || saving) {
      return;
    }

    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const response = await api.patch<{ message?: string }>("/api/student/contacts", {
        phone,
        guardianPhone,
      });
      await refreshAuth();
      setEditingContacts(false);
      setSuccess(response.data.message || "บันทึกเบอร์ติดต่อแล้ว");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "ไม่สามารถบันทึกเบอร์ติดต่อได้"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <StudentFeatureHero
        title="โปรไฟล์นักศึกษา"
        description="จัดการรูปโปรไฟล์และเบอร์โทรสำหรับติดต่อกับคณะ"
        imageSrc="/student-profile/student-id-lanyard.webp"
        imageClassName="object-center"
      />

      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section aria-labelledby="profile-student-heading" className={panelClassName}>
          <h2 id="profile-student-heading" className={sectionTitleClassName}>ข้อมูลนักศึกษา</h2>
          <AccountProfileSettings isStudent />
          <p className="text-sm leading-6 text-slate-600">{facultyFullName}</p>
          <p className="text-sm leading-6 text-slate-600">สาขาพยาบาลศาสตร์บัณฑิต</p>

          <dl className="mt-5 grid grid-cols-[minmax(0,1.5fr)_repeat(2,minmax(0,1fr))] gap-3 border-t border-slate-200 pt-4">
            {studentDetails.map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-medium text-slate-600">{label}</dt>
                <dd className="mt-1 break-words text-sm font-semibold tabular-nums text-slate-950">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="profile-contact-heading" className={panelClassName}>
          <form onSubmit={handleSaveContacts} aria-busy={saving}>
            <span role="status" className="sr-only">{saving ? "กำลังบันทึก" : ""}</span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="profile-contact-heading" className={sectionTitleClassName}>ข้อมูลการติดต่อ</h2>
              {editingContacts ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="relative inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0057a8] px-3 text-sm font-semibold text-white transition-colors hover:bg-[#00468a] disabled:opacity-60"
                  >
                    <span className={saving ? "opacity-0" : undefined}>ยืนยัน</span>
                    {saving ? <Loader2 aria-hidden="true" className="absolute size-4 animate-spin" /> : null}
                  </button>
                  <button
                    type="button"
                    onClick={cancelContactEditor}
                    disabled={saving}
                    className={secondaryButtonClassName}
                  >
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <button
                  ref={editButtonRef}
                  type="button"
                  onClick={openContactEditor}
                  className={secondaryButtonClassName}
                >
                  <Edit3 aria-hidden="true" className="size-4" />
                  แก้ไขเบอร์โทร
                </button>
              )}
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-600">หากต้องการเปลี่ยนอีเมลมหาวิทยาลัย ให้ติดต่อคณะ</p>
            <div className="mt-3 space-y-3">
              <StudentContactPanel
                email={user.email}
                phone={user.phone}
                guardianPhone={user.guardianPhone}
                listLayout
                phoneInputs={editingContacts ? {
                  phone: {
                    value: phone,
                    onChange: (event) => setPhone(event.target.value),
                    autoComplete: "tel",
                    autoFocus: true,
                    disabled: saving,
                  },
                  guardianPhone: {
                    value: guardianPhone,
                    onChange: (event) => setGuardianPhone(event.target.value),
                    disabled: saving,
                  },
                } : undefined}
              />
              {error ? <InlineAlert>{error}</InlineAlert> : null}
              <p className="text-xs text-slate-600">อัปเดตล่าสุด {updatedAtLabel}</p>
            </div>
          </form>
        </section>
      </div>
      <StudentPrivacyPanel />
      <RoleToast open={!!success} title={success} onClose={() => setSuccess("")} />
    </>
  );
}

export default function StudentProfilePage() {
  return (
    <StudentPageShell activePage="profile" canvasClassName="bg-[#f3f6fa]" contentClassName="mx-auto max-w-7xl space-y-6 sm:space-y-8">
      {(context) => <StudentProfileContent {...context} />}
    </StudentPageShell>
  );
}
