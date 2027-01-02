"use client";

import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { useAuth } from "@/context/auth.context";
import { useAdminRoster, type RosterFilters } from "@/hooks/use-admin-roster";
import { AdminShell } from "@/components/admin-shell";
import { RosterExportButton } from "@/components/admin/roster-export-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { computeAdaptiveRowsPerPage, ROSTER_ROWS } from "@/lib/list-pagination";
import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import {
  RosterSearchInput,
  RosterSelectFilter,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import { UI_ACTION_PRIMARY_COMPACT, UI_BUTTON_DANGER, UI_DIALOG_CANCEL, UI_DIALOG_DANGER, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import type { Role } from "@/types/auth";
import { hasRole } from "@/lib/roles";

type UserStatus = "active" | "inactive";
type StaffRole = Exclude<Role, "STUDENT">;
type RoleFilter = "ALL" | StaffRole;

type ManagedUser = {
  id: string;
  name: string;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  officeRoom: string | null;
  role: Role;
  roles: StaffRole[];
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
};

type UserFormSnapshot = {
  roles: StaffRole[];
  employeeId: string;
  officeRoom: string;
  name: string;
  email: string;
  status: UserStatus;
};

type FormErrors = {
  email: string;
  employeeId: string;
  name: string;
  roles: string;
  adminPassword: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const roleOptions: Array<{ label: string; value: StaffRole }> = [
  { value: "STUDENT_DEVELOPMENT", label: "งานพัฒนานักศึกษา" },
  { value: "ADVISOR", label: "อาจารย์ที่ปรึกษา" },
  { value: "MENTAL_HEALTH", label: "ผู้เชี่ยวชาญ" },
  { value: "EXECUTIVE", label: "ผู้บริหาร" },
  { value: "ADMIN", label: "ผู้ดูแลระบบ" },
];

const roleBadgeMap: Record<StaffRole, string> = {
  STUDENT_DEVELOPMENT: "border border-slate-300 bg-white text-slate-700",
  ADMIN: "border border-slate-300 bg-white text-slate-700",
  ADVISOR: "border border-slate-300 bg-white text-slate-700",
  EXECUTIVE: "border border-slate-300 bg-white text-slate-700",
  INSTRUCTOR: "border border-slate-300 bg-white text-slate-700",
  MENTAL_HEALTH: "border border-slate-300 bg-white text-slate-700",
};

const roleLabelMap: Record<StaffRole, string> = {
  STUDENT_DEVELOPMENT: "งานพัฒนานักศึกษา",
  ADMIN: "ผู้ดูแลระบบ",
  ADVISOR: "อาจารย์ที่ปรึกษา",
  EXECUTIVE: "ผู้บริหาร",
  INSTRUCTOR: "อาจารย์ที่ปรึกษา",
  MENTAL_HEALTH: "ผู้เชี่ยวชาญ",
};

const emptyErrors: FormErrors = {
  email: "",
  employeeId: "",
  name: "",
  roles: "",
  adminPassword: "",
};

const staffRolePriorityOrder: StaffRole[] = [
  "ADMIN",
  "EXECUTIVE",
  "STUDENT_DEVELOPMENT",
  "MENTAL_HEALTH",
  "ADVISOR",
];

const normalizeStaffRoles = (roles: StaffRole[]): StaffRole[] =>
  Array.from(new Set(roles)).sort(
    (left, right) => staffRolePriorityOrder.indexOf(left) - staffRolePriorityOrder.indexOf(right)
  );

const areSameStaffRoles = (left: StaffRole[], right: StaffRole[]): boolean => {
  const normalizedLeft = normalizeStaffRoles(left);
  const normalizedRight = normalizeStaffRoles(right);

  return normalizedLeft.length === normalizedRight.length && normalizedLeft.every((role, index) => normalizedRight[index] === role);
};

export default function ManageStaffPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  const [searchKeyword, setSearchKeyword] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | UserStatus>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingManagedUser, setEditingManagedUser] = useState<ManagedUser | null>(null);
  const editingUserId = editingManagedUser?.id;

  const [formRoles, setFormRoles] = useState<StaffRole[]>(["ADVISOR"]);
  const [formEmployeeId, setFormEmployeeId] = useState("");
  const [formOfficeRoom, setFormOfficeRoom] = useState("");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formStatus, setFormStatus] = useState<UserStatus>("active");
  const [formAdminPassword, setFormAdminPassword] = useState("");
  const [formErrors, setFormErrors] = useState<FormErrors>(emptyErrors);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<UserFormSnapshot | null>(null);

  const [showSuccessPopup, setShowSuccessPopup] = useState(false);
  const [successMessage, setSuccessMessage] = useState("บันทึกข้อมูลสำเร็จ");
  const [pendingDeleteUser, setPendingDeleteUser] = useState<ManagedUser | null>(null);
  const [pendingGrantAdmin, setPendingGrantAdmin] = useState(false);
  const [adminGrantConfirmText, setAdminGrantConfirmText] = useState("");

  const primaryFormRole = useMemo<StaffRole>(() => normalizeStaffRoles(formRoles)[0] || "ADVISOR", [formRoles]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [loading, router, user]);

  useEffect(() => {
    router.prefetch("/admin");
    router.prefetch("/admin/manage-students");
    router.prefetch("/admin/import");
  }, [router]);

  useEffect(() => {
    const updateRowsPerPage = () => {
      setRowsPerPage(computeAdaptiveRowsPerPage(window.innerHeight, window.innerWidth, ROSTER_ROWS));
    };

    updateRowsPerPage();
    window.addEventListener("resize", updateRowsPerPage);
    return () => window.removeEventListener("resize", updateRowsPerPage);
  }, []);

  const isAdmin = useMemo(() => hasRole(user, "ADMIN"), [user]);

  const rosterFilters: RosterFilters = { directory: "staff", search: searchKeyword, status: statusFilter, role: roleFilter };
  const {
    users: paginatedUsers, total, visiblePage, totalPages, startIndex: startItemIndex,
    endIndex: endItemIndex, loading: loadingUsers, hasRequestedPage, error: rosterError, refresh: refreshRoster,
  } = useAdminRoster<ManagedUser>(!loading && isAdmin, rosterFilters, currentPage, rowsPerPage);
  const canGoPrev = visiblePage > 1;
  const canGoNext = visiblePage < totalPages;

  const canSubmit = useMemo(() => {
    const trimmedName = formName.trim();
    const trimmedEmail = formEmail.trim();
    const trimmedEmployeeId = formEmployeeId.trim();
    const normalizedRoles = normalizeStaffRoles(formRoles);

    if (!trimmedName || (modalMode === "edit" && !trimmedEmployeeId) || !trimmedEmail || normalizedRoles.length === 0) {
      return false;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      return false;
    }

    if (modalMode === "add") {
      return true;
    }

    if (!initialFormSnapshot) {
      return false;
    }

    return (
      !areSameStaffRoles(initialFormSnapshot.roles, formRoles) ||
      initialFormSnapshot.employeeId !== trimmedEmployeeId ||
      initialFormSnapshot.officeRoom !== formOfficeRoom.trim() ||
      initialFormSnapshot.name !== trimmedName ||
      initialFormSnapshot.email !== trimmedEmail.toLowerCase() ||
      initialFormSnapshot.status !== formStatus ||
      (formRoles.includes("ADMIN") && Boolean(formAdminPassword))
    );
  }, [formAdminPassword, formEmail, formEmployeeId, formName, formOfficeRoom, formRoles, formStatus, initialFormSnapshot, modalMode]);

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  const resetForm = (roles: StaffRole[] = ["ADVISOR"]) => {
    setFormRoles(normalizeStaffRoles(roles));
    setFormEmployeeId("");
    setFormOfficeRoom("");
    setFormName("");
    setFormEmail("");
    setFormStatus("active");
    setFormAdminPassword("");
    setFormErrors(emptyErrors);
  };

  const openAddModal = () => {
    setModalMode("add");
    setEditingManagedUser(null);
    setInitialFormSnapshot(null);
    resetForm(["ADVISOR"]);
    setModalOpen(true);
  };

  const openEditModal = (managedUser: ManagedUser) => {
    if (managedUser.role === "STUDENT") {
      return;
    }

    setModalMode("edit");
    setEditingManagedUser(managedUser);
    setFormRoles(normalizeStaffRoles(managedUser.roles));
    setFormEmployeeId(managedUser.employeeId || "");
    setFormOfficeRoom(managedUser.officeRoom || "");
    setFormName(managedUser.name);
    setFormEmail(managedUser.email || "");
    setFormStatus(managedUser.status);
    setFormAdminPassword("");
    setFormErrors(emptyErrors);
    setInitialFormSnapshot({
      roles: normalizeStaffRoles(managedUser.roles),
      employeeId: managedUser.employeeId || "",
      officeRoom: managedUser.officeRoom || "",
      name: managedUser.name.trim(),
      email: (managedUser.email || "").trim().toLowerCase(),
      status: managedUser.status,
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    if (submitting) {
      return;
    }

    setModalOpen(false);
    setInitialFormSnapshot(null);
    setFormErrors(emptyErrors);
  };

  const showSuccess = (message: string) => {
    setSuccessMessage(message);
    setShowSuccessPopup(true);
  };

  const validateForm = (): { email: string; employeeId: string } | null => {
    const nextErrors: FormErrors = { ...emptyErrors };
    const trimmedName = formName.trim();
    const trimmedEmail = formEmail.trim();
    const trimmedEmployeeId = formEmployeeId.trim();
    const normalizedRoles = normalizeStaffRoles(formRoles);

    if (!trimmedName) {
      nextErrors.name = "กรุณาระบุชื่อ-นามสกุล";
    }

    if (normalizedRoles.length === 0) {
      nextErrors.roles = "กรุณาเลือกอย่างน้อย 1 role";
    }

    if (modalMode === "edit" && !trimmedEmployeeId) {
      nextErrors.employeeId = "กรุณาระบุรหัสพนักงาน/บุคลากร";
    }

    if (!trimmedEmail) {
      nextErrors.email = "รูปแบบอีเมลไม่ถูกต้อง";
    }

    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Email format is invalid";
    }

    if (normalizedRoles.includes("ADMIN") && formAdminPassword
      && (formAdminPassword.length < 12 || formAdminPassword !== formAdminPassword.trim() || new TextEncoder().encode(formAdminPassword).length > 72)) {
      nextErrors.adminPassword = "ใช้อย่างน้อย 12 ตัวอักษร ไม่เกิน 72 ไบต์ และไม่มีช่องว่างหัวท้าย";
    }

    setFormErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      return null;
    }

    return {
      email: trimmedEmail.toLowerCase(),
      employeeId: trimmedEmployeeId,
    };
  };

  const performSaveUser = async () => {
    const validated = validateForm();
    if (!validated) {
      return;
    }

    setSubmitting(true);
    setServerError("");

    const payload = {
      employeeId: modalMode === "add" ? undefined : validated.employeeId,
      name: formName.trim(),
      email: validated.email,
      officeRoom: formOfficeRoom.trim(),
      roles: normalizeStaffRoles(formRoles),
      status: formStatus,
      ...(formRoles.includes("ADMIN") && formAdminPassword ? { adminPassword: formAdminPassword } : {}),
    };

    try {
      if (modalMode === "add") {
        await api.post("/api/admin/users", payload);
        showSuccess("เพิ่มบัญชีบุคลากรแล้ว");
      } else {
        if (!editingUserId) {
          setServerError("ไม่พบข้อมูลที่ต้องการแก้ไข");
          return;
        }

        await api.put(`/api/admin/users/${editingUserId}`, payload);
        showSuccess("บันทึกข้อมูลบุคลากรแล้ว");
      }

      setPendingGrantAdmin(false);
      setAdminGrantConfirmText("");
      closeModal();
      refreshRoster();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "บันทึกข้อมูลบุคลากรไม่สำเร็จ ลองใหม่อีกครั้ง"));
    } finally {
      setSubmitting(false);
    }
  };

  const saveUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError("");

    const validated = validateForm();
    if (!validated) {
      return;
    }

    const nextRoles = normalizeStaffRoles(formRoles);
    const willHaveAdmin = nextRoles.includes("ADMIN");
    const hadAdmin =
      modalMode === "edit" && Boolean(editingManagedUser?.roles.includes("ADMIN"));

    if (willHaveAdmin && !hadAdmin) {
      setAdminGrantConfirmText("");
      setPendingGrantAdmin(true);
      return;
    }

    await performSaveUser();
  };

  const handleDeleteUser = (managedUser: ManagedUser) => {
    if (deletingId) {
      return;
    }

    setPendingDeleteUser(managedUser);
  };



  const confirmDeleteUser = async () => {
    if (!pendingDeleteUser) {
      return;
    }

    setDeletingId(pendingDeleteUser.id);
    setServerError("");

    try {
      await api.delete(`/api/admin/users/${pendingDeleteUser.id}`);
      showSuccess("ลบบัญชีบุคลากรแล้ว");
      refreshRoster();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "ลบบัญชีบุคลากรไม่สำเร็จ ลองใหม่อีกครั้ง"));
    } finally {
      setDeletingId(null);
      setPendingDeleteUser(null);
    }
  };

  const showRosterPreview = loadingUsers && !hasRequestedPage;

  if (loading) {
    return <PageLoader />;
  }

  if (!user) {
    return null;
  }

  if (!isAdmin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
          <div className="mb-3 inline-flex items-center gap-2 rounded-lg bg-white/70 px-3 py-2">
            <ShieldAlert className="h-4 w-4" />
            <span className="text-xs font-semibold">เฉพาะผู้ดูแลระบบ</span>
          </div>
          <h1 className="text-xl font-semibold">ไม่มีสิทธิ์เข้าถึงหน้านี้</h1>
          <p className="mt-2 text-sm">หน้านี้สำหรับผู้ดูแลระบบเท่านั้น</p>
          <Link href="/admin" className="mt-4 inline-flex rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-medium">
            กลับไป Dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <AdminShell
      activeNav="staff"
      onLogout={handleLogout}
      title="จัดการบุคลากร"
    >
      <RoleToast
        open={showSuccessPopup}
        title={successMessage}
        tone="success"
        onClose={() => setShowSuccessPopup(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteUser)}
        loading={Boolean(pendingDeleteUser && deletingId === pendingDeleteUser.id)}
        placement="admin-content"
        title="ลบบัญชีบุคลากร?"
        description={
          pendingDeleteUser
            ? `${pendingDeleteUser.name} (${pendingDeleteUser.employeeId || pendingDeleteUser.email || pendingDeleteUser.id}) จะถูกลบถาวรและกู้คืนไม่ได้`
            : ""
        }
        confirmLabel="ลบถาวร"
        cancelLabel="ยกเลิก"
        onCancel={() => {
          if (!deletingId) {
            setPendingDeleteUser(null);
          }
        }}
        onConfirm={() => {
          void confirmDeleteUser();
        }}
      />

      {pendingGrantAdmin ? (
        <AppDialogShell
          labelledBy="grant-admin-title"
          describedBy="grant-admin-description"
          panelClassName="max-w-md"
          zIndexClassName="z-[10001]"
          onEscape={
            submitting
              ? undefined
              : () => {
                  setPendingGrantAdmin(false);
                  setAdminGrantConfirmText("");
                }
          }
        >
          <div className="relative px-6 pb-6 pt-8 sm:px-8">
            <h2 id="grant-admin-title" className="text-lg font-bold text-slate-900">
              ยืนยันมอบสิทธิ์ผู้ดูแลระบบ
            </h2>
            <p id="grant-admin-description" className="mt-3 text-sm leading-6 text-slate-600">
              บัญชีนี้จะจัดการผู้ใช้และตั้งค่าระบบได้ พิมพ์{" "}
              <span className="font-semibold text-slate-900">ADMIN</span> เพื่อยืนยัน
            </p>
            <input
              value={adminGrantConfirmText}
              onChange={(event) => setAdminGrantConfirmText(event.target.value)}
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#0057A8] focus:ring-2 focus:ring-[#0057A8]/30"
              placeholder="พิมพ์ ADMIN"
              autoComplete="off"
              disabled={submitting}
            />
            <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse sm:justify-center">
              <button
                type="button"
                className={UI_DIALOG_DANGER}
                disabled={submitting || adminGrantConfirmText.trim() !== "ADMIN"}
                onClick={() => {
                  void performSaveUser();
                }}
              >
                <ConfirmSubmitLabel busy={submitting}>มอบสิทธิ์ ADMIN</ConfirmSubmitLabel>
              </button>
              <button
                type="button"
                className={UI_DIALOG_CANCEL}
                disabled={submitting}
                onClick={() => {
                  setPendingGrantAdmin(false);
                  setAdminGrantConfirmText("");
                }}
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </AppDialogShell>
      ) : null}

      <div className="space-y-6">
        <div className="ui-split-row flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h1 className={UI_PAGE_TITLE}>จัดการบุคลากร</h1>
            <p className={UI_PAGE_DESCRIPTION}>ดูแลบัญชีอาจารย์ ผู้เชี่ยวชาญ ผู้บริหาร และผู้ดูแลระบบ แยกจากบัญชีนักศึกษาอย่างชัดเจน</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
            <RosterExportButton filters={rosterFilters} total={total} disabled={loadingUsers} />
            <Link
              href="/admin/import"
              className={UI_BUTTON_SECONDARY}
            >
              นำเข้าบุคลากร
            </Link>
            <button
              type="button"
              onClick={openAddModal}
              className={UI_BUTTON_PRIMARY}
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              เพิ่มบุคลากรใหม่
            </button>
          </div>
        </div>

        {serverError ? <InlineAlert className="p-4">{serverError}</InlineAlert> : null}
        {rosterError ? (
          <InlineAlert className="p-4">
            {rosterError} <button type="button" className="font-semibold underline" onClick={refreshRoster}>ลองใหม่</button>
          </InlineAlert>
        ) : null}

        <div className="overflow-clip rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50 p-4 md:flex-row md:items-center">
            <RosterSearchInput
              value={searchKeyword}
              onChange={(value) => { setSearchKeyword(value); setCurrentPage(1); }}
              placeholder="ค้นหาชื่อ, อีเมล, หรือรหัสพนักงาน..."
              aria-label="ค้นหาบุคลากร"
            />
            <RosterToolbarEnd>
              <RosterSelectFilter
                value={roleFilter}
                onChange={(value) => { setRoleFilter(value as RoleFilter); setCurrentPage(1); }}
                aria-label="กรองบทบาท"
              >
                <option value="ALL">ทุกบทบาท</option>
                {roleOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </RosterSelectFilter>
              <RosterSelectFilter
                value={statusFilter}
                onChange={(value) => { setStatusFilter(value as "ALL" | UserStatus); setCurrentPage(1); }}
                aria-label="กรองสถานะ"
              >
                <option value="ALL">ทุกสถานะ</option>
                <option value="active">ใช้งาน</option>
                <option value="inactive">ระงับ</option>
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </div>

          {loadingUsers && hasRequestedPage && <LoadingStatus />}
          <div className="relative overflow-hidden" aria-busy={loadingUsers && hasRequestedPage || undefined}>
            {showRosterPreview ? (
              <InlineLoader variant="table" label="กำลังโหลดข้อมูลบุคลากร" flush fill={paginatedUsers.length > 0} rows={paginatedUsers.length || undefined} />
            ) : !rosterError && paginatedUsers.length === 0 ? (
              <p role="status" className="px-5 py-10 text-center text-sm text-slate-600">ไม่พบบุคลากร</p>
            ) : null}
            {paginatedUsers.length > 0 && <div className={`divide-y divide-slate-100 md:hidden ${showRosterPreview ? "invisible" : ""}`}>
              {paginatedUsers.map((managedUser) => (
                <div key={managedUser.id} className="flex items-start gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{managedUser.name}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-600">
                      <span className="tabular-nums">{managedUser.employeeId || "-"}</span>
                      {managedUser.email ? ` · ${managedUser.email}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {managedUser.roles.map((role) => (
                        <span key={role} className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${roleBadgeMap[role]}`}>
                          {roleLabelMap[role]}
                        </span>
                      ))}
                      <span className={`${STATUS_BADGE_COMPACT} ${managedUser.status === "active" ? UI_STATUS_DONE : UI_STATUS_NEUTRAL}`}>{managedUser.status === "active" ? "ใช้งาน" : "ระงับ"}</span>
                    </div>
                  </div>
                  <button type="button" onClick={() => openEditModal(managedUser)} className={`${UI_ACTION_PRIMARY_COMPACT} shrink-0`}>
                    <Pencil className="h-3.5 w-3.5" />
                    แก้ไข
                  </button>
                </div>
              ))}
            </div>}

            {paginatedUsers.length > 0 && <div role="region" aria-label="ตารางทะเบียนบุคลากร" tabIndex={0} className={`hidden overflow-x-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700 md:block ${showRosterPreview ? "invisible" : ""}`}>
              <table className="w-full table-fixed text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="hidden xl:table-cell w-16 px-4 py-4 text-center font-medium">ลำดับ</th>
                    <th className="w-[38%] px-4 py-4 font-medium xl:w-[21%]">ชื่อ-นามสกุล</th>
                    <th className="w-[26%] px-4 py-4 font-medium xl:w-[17%]">บทบาท</th>
                    <th className="hidden xl:table-cell w-[12%] px-4 py-4 font-medium">รหัสพนักงาน</th>
                    <th className="hidden xl:table-cell w-[19%] px-4 py-4 font-medium">อีเมล</th>
                    <th className="w-[16%] px-4 py-4 text-center font-medium xl:w-[11%]">สถานะ</th>
                    <th className="w-[20%] px-4 py-4 text-right font-medium xl:w-28">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedUsers.map((managedUser, index) => {
                    return (
                      <tr key={managedUser.id} className="transition-colors hover:bg-slate-50">
                        <td className="hidden xl:table-cell px-4 py-4 text-center text-slate-600">{startItemIndex + index + 1}</td>
                        <td className="px-4 py-4 font-medium text-slate-900">
                          <p className="truncate">{managedUser.name}</p>
                          <p className="mt-1 truncate text-xs font-normal text-slate-600 xl:hidden">
                            <span className="tabular-nums">{managedUser.employeeId || "-"}</span>
                            {managedUser.email ? ` · ${managedUser.email}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-1">
                            {managedUser.roles.map((role) => (
                              <span key={role} className={`inline-flex max-w-full rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${roleBadgeMap[role]}`}>
                                {roleLabelMap[role]}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="hidden xl:table-cell px-4 py-4 text-sm tabular-nums text-slate-700 [overflow-wrap:anywhere]" title={managedUser.employeeId || undefined}>{managedUser.employeeId || "-"}</td>
                        <td className="hidden xl:table-cell px-4 py-4 text-slate-600">
                          <p className="truncate">{managedUser.email || "-"}</p>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <span className={`${STATUS_BADGE_COMPACT} ${managedUser.status === "active" ? UI_STATUS_DONE : UI_STATUS_NEUTRAL}`}>{managedUser.status === "active" ? "ใช้งาน" : "ระงับ"}</span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditModal(managedUser)}
                            className={UI_ACTION_PRIMARY_COMPACT}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            แก้ไข
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>}
          </div>

          <ListPaginationFooter
            total={total}
            rangeStart={startItemIndex + 1}
            rangeEnd={endItemIndex}
            currentPage={visiblePage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            pending={loadingUsers}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            onPrev={() => setCurrentPage(Math.max(1, visiblePage - 1))}
            onNext={() => setCurrentPage(Math.min(totalPages, visiblePage + 1))}
          />
        </div>
      </div>

      {modalOpen && (
        <AppDialogShell labelledBy="staff-account-title" onEscape={closeModal} panelClassName="max-w-4xl">
          <AppDialogHeader titleId="staff-account-title" title={modalMode === "add" ? "เพิ่มบุคลากรใหม่" : "แก้ไขข้อมูลบุคลากร"}
            closeLabel="ปิดฟอร์มบุคลากร" onClose={closeModal} />

          <form className="flex min-h-0 flex-1 flex-col" onSubmit={saveUser}>
            <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 sm:p-6 lg:grid-cols-2">
            <div className="lg:col-span-2">
              <label htmlFor="staff-account-primary-role" className="mb-1 block text-sm font-medium text-gray-700">
                บทบาท (Role) <span className="text-red-600">*</span>
              </label>
              <select
                id="staff-account-primary-role"
                value={primaryFormRole}
                onChange={() => undefined}
                disabled
                className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
              >
                {roleOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-600">หลังเข้าสู่ระบบ ระบบจะเปิดหน้าของบทบาทที่สูงที่สุดก่อน สลับบทบาทได้จากเมนู</p>
              <div role="group" aria-label="เลือกบทบาท" aria-describedby={formErrors.roles ? "staff-account-roles-error" : undefined} className="mt-3 grid gap-2 sm:grid-cols-2">
                {roleOptions.map((option) => {
                  const checked = formRoles.includes(option.value);

                  return (
                    <label
                      key={option.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors ${
                        checked ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <AnimatedCheckbox
                        checked={checked}
                        onChange={(event) => {
                          setFormRoles((current) => {
                            const nextRoles = event.target.checked
                              ? [...current, option.value]
                              : current.filter((role) => role !== option.value);

                            return normalizeStaffRoles(nextRoles);
                          });
                          setFormErrors((current) => ({ ...current, roles: "" }));
                        }}
                      />
                      <span className="text-sm text-slate-700">{option.label}</span>
                    </label>
                  );
                })}
              </div>
              {formErrors.roles && <p id="staff-account-roles-error" className="mt-1 text-xs text-red-600">{formErrors.roles}</p>}
              {modalMode === "edit" && <p className="mt-1 text-xs text-slate-600">แก้บทบาทหลักไม่ได้ เพื่อไม่ให้กระทบสิทธิ์และข้อมูลเดิม</p>}
            </div>

            <div>
              <label htmlFor="staff-account-employee-id" className="mb-1 block text-sm font-medium text-gray-700">
                รหัสพนักงาน / บุคลากร <span className="text-red-600">*</span>
              </label>
              <input
                id="staff-account-employee-id"
                aria-invalid={Boolean(formErrors.employeeId)}
                aria-describedby={formErrors.employeeId ? "staff-account-employee-error" : undefined}
                type="text"
                value={formEmployeeId}
                onChange={(event) => {
                  setFormEmployeeId(event.target.value);
                  setFormErrors((current) => ({ ...current, employeeId: "" }));
                }}
                required
                readOnly={modalMode === "add"}
                disabled={modalMode === "add"}
                className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                  formErrors.employeeId
                    ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                    : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                } ${modalMode === "add" ? "cursor-not-allowed bg-slate-100 text-slate-600" : ""}`}
                placeholder="ระบบจะสร้างให้อัตโนมัติ"
              />
              {modalMode === "add" ? (
                <p className="mt-1 text-xs text-slate-600">
                  ระบบจะสร้างรหัสตามบทบาทเมื่อบันทึก
                </p>
              ) : null}
              {formErrors.employeeId && <p id="staff-account-employee-error" className="mt-1 text-xs text-red-600">{formErrors.employeeId}</p>}
            </div>

            <div>
              <label htmlFor="staff-account-name" className="mb-1 block text-sm font-medium text-gray-700">
                ชื่อ-นามสกุล <span className="text-red-600">*</span>
              </label>
              <input
                id="staff-account-name"
                aria-invalid={Boolean(formErrors.name)}
                aria-describedby={formErrors.name ? "staff-account-name-error" : undefined}
                type="text"
                value={formName}
                onChange={(event) => {
                  setFormName(event.target.value);
                  setFormErrors((current) => ({ ...current, name: "" }));
                }}
                required
                className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                  formErrors.name
                    ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                    : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                }`}
                placeholder="เช่น สมศรี มั่นคง"
              />
              {formErrors.name && <p id="staff-account-name-error" className="mt-1 text-xs text-red-600">{formErrors.name}</p>}
            </div>

            <div>
              <label htmlFor="staff-account-email" className="mb-1 block text-sm font-medium text-gray-700">อีเมล</label>
              <input
                id="staff-account-email"
                aria-invalid={Boolean(formErrors.email)}
                aria-describedby={formErrors.email ? "staff-account-email-error" : undefined}
                type="email"
                value={formEmail}
                onChange={(event) => {
                  setFormEmail(event.target.value);
                  setFormErrors((current) => ({ ...current, email: "" }));
                }}
                required
                className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                  formErrors.email
                    ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                    : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                }`}
                placeholder="example@nucare.local"
              />
              {formErrors.email && <p id="staff-account-email-error" className="mt-1 text-xs text-red-600">{formErrors.email}</p>}
            </div>

            <div>
              <label htmlFor="staff-account-office-room" className="mb-1 block text-sm font-medium text-gray-700">ห้องพักอาจารย์ <span className="font-normal text-slate-600">(ไม่บังคับ)</span></label>
              <input
                id="staff-account-office-room"
                type="text"
                value={formOfficeRoom}
                maxLength={120}
                onChange={(event) => setFormOfficeRoom(event.target.value)}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                placeholder="เช่น 6504/1"
              />
            </div>

            <div>
              <label htmlFor="staff-account-status" className="mb-1 block text-sm font-medium text-gray-700">สถานะ</label>
              <select
                id="staff-account-status"
                value={formStatus}
                onChange={(event) => setFormStatus(event.target.value as UserStatus)}
                className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
              >
                <option value="active">ใช้งาน</option>
                <option value="inactive">ระงับ</option>
              </select>
            </div>

            {formRoles.includes("ADMIN") ? (
              <div className="lg:col-span-2">
                <label htmlFor="staff-account-admin-password" className="mb-1 block text-sm font-medium text-gray-700">รหัสผ่านผู้ดูแลระบบ</label>
                <input
                  id="staff-account-admin-password"
                  type="password"
                  autoComplete="new-password"
                  value={formAdminPassword}
                  maxLength={72}
                  aria-invalid={Boolean(formErrors.adminPassword)}
                  aria-describedby="staff-account-admin-password-hint"
                  onChange={(event) => {
                    setFormAdminPassword(event.target.value);
                    setFormErrors((current) => ({ ...current, adminPassword: "" }));
                  }}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                />
                <p id="staff-account-admin-password-hint" className={`mt-1 text-xs ${formErrors.adminPassword ? "text-red-600" : "text-slate-600"}`}>
                  {formErrors.adminPassword || (modalMode === "edit" && editingManagedUser?.roles.includes("ADMIN")
                    ? "เว้นว่างถ้าไม่เปลี่ยน ตั้งใหม่แล้วบัญชีนี้ต้องเข้าสู่ระบบอีกครั้ง"
                    : "อย่างน้อย 12 ตัวอักษร เว้นว่างได้ถ้าเข้าด้วย KKU SSO เท่านั้น")}
                </p>
              </div>
            ) : null}

            {modalMode === "edit" && editingManagedUser ? (
              <section aria-labelledby="delete-account-heading" className="ui-split-row flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between lg:col-span-2">
                <div className="min-w-0">
                  <h3 id="delete-account-heading" className="text-sm font-semibold text-slate-900">ลบบัญชี</h3>
                  <p className="mt-0.5 text-xs leading-5 text-slate-600">ลบถาวรและกู้คืนไม่ได้ บัญชีที่มีประวัติในระบบให้เปลี่ยนสถานะเป็นระงับแทน</p>
                </div>
                <button
                  type="button"
                  disabled={deletingId === editingManagedUser.id}
                  onClick={() => handleDeleteUser(editingManagedUser)}
                  className={`${UI_BUTTON_DANGER} w-full shrink-0 sm:w-auto`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {deletingId === editingManagedUser.id ? "กำลังลบ..." : "ลบบัญชีบุคลากร"}
                </button>
              </section>
            ) : null}

            </div>
            <div className="flex shrink-0 flex-wrap justify-center gap-3 border-t border-gray-100 bg-white px-5 py-3">
              <button type="button" onClick={closeModal} className={UI_DIALOG_CANCEL}>
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={submitting || !canSubmit}
                className={UI_DIALOG_PRIMARY}
              >
                <ConfirmSubmitLabel busy={submitting}>
                  {submitting ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
                </ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </AppDialogShell>
      )}

      <style jsx>{`
        .checkmark {
          width: 48px;
          height: 48px;
          border-radius: 50%;
          display: block;
          stroke-width: 2.5;
          stroke: #10b981;
          stroke-miterlimit: 10;
        }

        @media (min-width: 640px) {
          .checkmark {
            width: 56px;
            height: 56px;
          }
        }

        .checkmark-circle {
          stroke-dasharray: 166;
          stroke-dashoffset: 166;
          stroke-width: 2.5;
          stroke-miterlimit: 10;
          stroke: #10b981;
          fill: none;
          animation: stroke 0.6s cubic-bezier(0.65, 0, 0.45, 1) forwards;
        }

        .checkmark-check {
          transform-origin: 50% 50%;
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: stroke 0.3s cubic-bezier(0.65, 0, 0.45, 1) 0.6s forwards;
        }

        @keyframes stroke {
          100% {
            stroke-dashoffset: 0;
          }
        }
      `}</style>
    </AdminShell>
  );
}
