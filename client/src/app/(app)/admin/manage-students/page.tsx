"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { useAuth } from "@/context/auth.context";
import { useAdminRoster } from "@/hooks/use-admin-roster";
import { AdminShell } from "@/components/admin-shell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { BodyPortal } from "@/components/ui/body-portal";
import { DialogBackdrop } from "@/components/ui/dialog-backdrop";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import {
  RosterSearchInput,
  RosterSelectFilter,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import { UI_ACTION_PRIMARY_COMPACT, UI_BUTTON_DANGER, UI_DIALOG_CLOSE } from "@/lib/ui-classes";
import {
  MAX_STUDY_YEAR,
  normalizeStudyYear,
  STUDY_YEAR_OPTIONS,
} from "@/lib/study-year";
import { formatThaiDate } from "@/lib/student-dashboard";
import { formatStudentIdInput, STUDENT_ID_FORMAT_MESSAGE, STUDENT_ID_PATTERN } from "@/lib/student-id";

type UserStatus = "active" | "inactive";
type StatusFilter = "ALL" | UserStatus | "expiring";

type ApiUser = {
  id: string;
  name: string;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  studyYear: number | null;
  section: string | null;
  role: string;
  roles?: string[];
  advisorId: string | null;
  advisorName: string | null;
  instructorIds?: string[];
  instructorNames?: string[];
  status: UserStatus;
  deletionDate: string | null;
  createdAt: string;
  updatedAt: string;
};

type ManagedUser = Omit<ApiUser, "role"> & {
  role: "STUDENT";
};

type StaffUser = {
  id: string;
  name: string;
  email: string | null;
  employeeId: string | null;
  role: string;
  roles?: string[];
};

type StaffResponse = {
  staff: StaffUser[];
};

type UserMutationResponse = {
  temporaryPassword?: string;
};

type UserFormSnapshot = {
  studentId: string;
  name: string;
  email: string;
  studyYear: number;
  section: string;
  advisorId: string;
  instructorIds: string[];
  status: UserStatus;
};

type FormErrors = {
  email: string;
  name: string;
  section: string;
  studyYear: string;
  studentId: string;
};

type BulkStudyYearUpdateResponse = {
  updatedCount: number;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SECTION_MAX_LENGTH = 50;

const emptyErrors: FormErrors = {
  email: "",
  name: "",
  section: "",
  studyYear: "",
  studentId: "",
};

const normalizeStudentId = (raw: string): string => {
  const normalized = raw.trim();
  if (!STUDENT_ID_PATTERN.test(normalized)) {
    throw new Error(STUDENT_ID_FORMAT_MESSAGE);
  }

  return normalized;
};

/** แสดงกำหนดลบของบัญชีที่ปิดอยู่ บัญชีที่เลยกำหนดยังรอปิดเคสหรือรอรอบลบถัดไป */
function DeletionDate({ value }: { value: string | null }) {
  if (!value) return null;
  return (
    <p className="mt-1 text-xs text-slate-600">
      {new Date(value) <= new Date() ? "ครบกำหนดลบแล้ว" : `ลบ ${formatThaiDate(value)}`}
    </p>
  );
}

export default function ManageStudentsPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  const [searchKeyword, setSearchKeyword] = useState("");
  const [yearFilter, setYearFilter] = useState<"ALL" | string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingManagedUser, setEditingManagedUser] = useState<ManagedUser | null>(null);
  const editingUserId = editingManagedUser?.id;

  const [formStudentId, setFormStudentId] = useState("");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formStudyYear, setFormStudyYear] = useState("1");
  const [formSection, setFormSection] = useState("");
  const [formAdvisorId, setFormAdvisorId] = useState("");
  const [formInstructorIds, setFormInstructorIds] = useState<string[]>([]);
  const [formStatus, setFormStatus] = useState<UserStatus>("active");
  const [formErrors, setFormErrors] = useState<FormErrors>(emptyErrors);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<UserFormSnapshot | null>(null);
  const [advisorOptions, setAdvisorOptions] = useState<StaffUser[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkFromStudyYear, setBulkFromStudyYear] = useState("1");
  const [bulkToStudyYear, setBulkToStudyYear] = useState("2");
  const [bulkUpdating, setBulkUpdating] = useState(false);

  const [showSuccessPopup, setShowSuccessPopup] = useState(false);
  const [successMessage, setSuccessMessage] = useState("บันทึกข้อมูลสำเร็จ");
  const [successTemporaryPassword, setSuccessTemporaryPassword] = useState("");
  const [pendingDeleteUser, setPendingDeleteUser] = useState<ManagedUser | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [loading, router, user]);

  useEffect(() => {
    router.prefetch("/admin");
    router.prefetch("/admin/manage-staff");
    router.prefetch("/admin/import");
  }, [router]);

  useEffect(() => {
    const updateRowsPerPage = () => {
      const viewportHeight = window.innerHeight;
      const isMobileViewport = window.innerWidth < 768;
      const reservedHeight = isMobileViewport ? 520 : 340;
      const estimatedRowHeight = isMobileViewport ? 152 : 56;
      const minRows = isMobileViewport ? 3 : 8;
      const maxRows = isMobileViewport ? 8 : 16;
      const computedRows = Math.max(minRows, Math.floor((viewportHeight - reservedHeight) / estimatedRowHeight));
      setRowsPerPage(Math.min(maxRows, computedRows));
    };

    updateRowsPerPage();
    window.addEventListener("resize", updateRowsPerPage);
    return () => window.removeEventListener("resize", updateRowsPerPage);
  }, []);

  const isAdmin = useMemo(() => user?.role === "ADMIN", [user]);

  const {
    users: paginatedUsers, total, visiblePage, totalPages, startIndex: startItemIndex,
    endIndex: endItemIndex, yearCounts, loading: loadingUsers, hasRequestedPage, error: rosterError, refresh: refreshRoster,
  } = useAdminRoster<ManagedUser>(!loading && isAdmin, {
    directory: "students", search: searchKeyword, status: statusFilter, year: yearFilter,
  }, currentPage, rowsPerPage);
  const canGoPrev = visiblePage > 1;
  const canGoNext = visiblePage < totalPages;
  const yearOptions = yearCounts.flatMap(({ studyYear }) => studyYear !== null && studyYear > 0 ? [studyYear] : []);
  const studentCountsByStudyYear = STUDY_YEAR_OPTIONS.map((studyYear) => ({
    count: yearCounts.find((item) => item.studyYear === studyYear)?.count ?? 0,
    studyYear,
  }));
  const bulkPromotionMatchCount = studentCountsByStudyYear.find((item) => String(item.studyYear) === bulkFromStudyYear)?.count ?? 0;
  const bulkPromotionHasChanges = bulkFromStudyYear !== bulkToStudyYear;

  useEffect(() => {
    const nextStudyYear = Math.min(MAX_STUDY_YEAR, Number.parseInt(bulkFromStudyYear, 10) + 1);
    setBulkToStudyYear(String(nextStudyYear));
  }, [bulkFromStudyYear]);

  const canSubmit = useMemo(() => {
    const trimmedName = formName.trim();
    const trimmedEmail = formEmail.trim();
    const trimmedStudentId = formStudentId.trim();
    const trimmedSection = formSection.trim();
    const normalizedStudyYear = Number.parseInt(formStudyYear, 10);

    if (!trimmedName || !trimmedStudentId || !trimmedSection) {
      return false;
    }

    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      return false;
    }

    try {
      normalizeStudentId(trimmedStudentId);
    } catch {
      return false;
    }

    if (!Number.isFinite(normalizedStudyYear) || normalizedStudyYear < 1 || normalizedStudyYear > MAX_STUDY_YEAR) {
      return false;
    }

    if (trimmedSection.length > SECTION_MAX_LENGTH) {
      return false;
    }

    if (modalMode === "add") {
      return true;
    }

    if (!initialFormSnapshot) {
      return false;
    }

    return (
      initialFormSnapshot.studentId !== trimmedStudentId ||
      initialFormSnapshot.name !== trimmedName ||
      initialFormSnapshot.email !== trimmedEmail.toLowerCase() ||
      initialFormSnapshot.studyYear !== normalizedStudyYear ||
      initialFormSnapshot.section !== trimmedSection ||
      initialFormSnapshot.advisorId !== formAdvisorId ||
      initialFormSnapshot.instructorIds.join(",") !== formInstructorIds.join(",") ||
      initialFormSnapshot.status !== formStatus
    );
  }, [formAdvisorId, formEmail, formInstructorIds, formName, formSection, formStatus, formStudentId, formStudyYear, initialFormSnapshot, modalMode]);

  useEffect(() => {
    if (loading || !isAdmin) return;
    const controller = new AbortController();
    void api.get<StaffResponse>("/api/admin/staff", {
      params: { role: "ADVISOR" },
      signal: controller.signal,
    }).then((response) => setAdvisorOptions(response.data.staff)).catch(() => {
      if (!controller.signal.aborted) setServerError("โหลดรายชื่ออาจารย์ที่ปรึกษาไม่สำเร็จ");
    });
    return () => controller.abort();
  }, [loading, isAdmin]);

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  const resetForm = () => {
    setFormStudentId("");
    setFormName("");
    setFormEmail("");
    setFormStudyYear("1");
    setFormSection("");
    setFormAdvisorId("");
    setFormInstructorIds([]);
    setFormStatus("active");
    setFormErrors(emptyErrors);
  };

  const openAddModal = () => {
    setModalMode("add");
    setEditingManagedUser(null);
    setInitialFormSnapshot(null);
    resetForm();
    setModalOpen(true);
  };

  const openEditModal = (managedUser: ManagedUser) => {
    setModalMode("edit");
    setEditingManagedUser(managedUser);
    setFormStudentId(managedUser.studentId || "");
    setFormName(managedUser.name);
    setFormEmail(managedUser.email || "");
    setFormStudyYear(String(managedUser.studyYear || 1));
    setFormSection(managedUser.section || "");
    setFormAdvisorId(managedUser.advisorId || "");
    setFormInstructorIds(managedUser.instructorIds || []);
    setFormStatus(managedUser.status);
    setFormErrors(emptyErrors);
    setInitialFormSnapshot({
      studentId: managedUser.studentId || "",
      name: managedUser.name.trim(),
      email: (managedUser.email || "").trim().toLowerCase(),
      studyYear: managedUser.studyYear || 1,
      section: (managedUser.section || "").trim(),
      advisorId: managedUser.advisorId || "",
      instructorIds: managedUser.instructorIds || [],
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

  const showSuccess = (message: string, temporaryPassword = "") => {
    setSuccessMessage(message);
    setSuccessTemporaryPassword(temporaryPassword);
    setShowSuccessPopup(true);
  };

  const validateForm = (): { email: string | null; section: string; studentId: string; studyYear: number } | null => {
    const nextErrors: FormErrors = { ...emptyErrors };
    const trimmedName = formName.trim();
    const trimmedEmail = formEmail.trim();
    const trimmedSection = formSection.trim();
    const trimmedStudentId = formStudentId.trim();
    let normalizedStudentId = "";
    let normalizedStudyYear = 1;

    if (!trimmedName) {
      nextErrors.name = "กรุณาระบุชื่อ-นามสกุล";
    }

    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "รูปแบบอีเมลไม่ถูกต้อง";
    }

    if (!trimmedStudentId) {
      nextErrors.studentId = "กรุณาระบุรหัสนักศึกษา";
    } else {
      try {
        normalizedStudentId = normalizeStudentId(trimmedStudentId);
      } catch (error) {
        nextErrors.studentId = error instanceof Error ? error.message : "รหัสนักศึกษาไม่ถูกต้อง";
      }
    }

    try {
      normalizedStudyYear = normalizeStudyYear(formStudyYear);
    } catch (error) {
      nextErrors.studyYear = error instanceof Error ? error.message : "ข้อมูลชั้นปีไม่ถูกต้อง";
    }

    if (!trimmedSection) {
      nextErrors.section = "กรุณาระบุเซค (section)";
    } else if (trimmedSection.length > SECTION_MAX_LENGTH) {
      nextErrors.section = `เซคต้องไม่เกิน ${SECTION_MAX_LENGTH} ตัวอักษร`;
    }

    setFormErrors(nextErrors);

    if (Object.values(nextErrors).some(Boolean)) {
      return null;
    }

    return {
      email: trimmedEmail || null,
      section: trimmedSection,
      studentId: normalizedStudentId,
      studyYear: normalizedStudyYear,
    };
  };

  const saveUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError("");

    const validated = validateForm();
    if (!validated) {
      return;
    }

    setSubmitting(true);

    const payload = {
      role: "STUDENT" as const,
      studentId: validated.studentId,
      name: formName.trim(),
      email: validated.email || undefined,
      studyYear: validated.studyYear,
      section: validated.section,
      advisorId: formAdvisorId || null,
      instructorIds: [],
      status: formStatus,
    };

    try {
      if (modalMode === "add") {
        const response = await api.post<UserMutationResponse>("/api/admin/users", payload);
        showSuccess("เพิ่มนักศึกษาแล้ว", response.data.temporaryPassword);
      } else {
        if (!editingUserId) {
          setServerError("ไม่พบข้อมูลที่ต้องการแก้ไข");
          return;
        }

        await api.put(`/api/admin/users/${editingUserId}`, payload);
        showSuccess("บันทึกข้อมูลนักศึกษาแล้ว");
      }

      closeModal();
      refreshRoster();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "บันทึกข้อมูลนักศึกษาไม่สำเร็จ ลองใหม่อีกครั้ง"));
    } finally {
      setSubmitting(false);
    }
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
      showSuccess("ลบข้อมูลนักศึกษาแล้ว");
      refreshRoster();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "ลบข้อมูลนักศึกษาไม่สำเร็จ ลองใหม่อีกครั้ง"));
    } finally {
      setDeletingId(null);
      setPendingDeleteUser(null);
    }
  };

  const openBulkPromotionModal = () => {
    const firstAvailableStudyYear = studentCountsByStudyYear.find((item) => item.count > 0)?.studyYear ?? 1;
    setBulkFromStudyYear(String(firstAvailableStudyYear));
    setBulkToStudyYear(String(Math.min(MAX_STUDY_YEAR, firstAvailableStudyYear + 1)));
    setBulkModalOpen(true);
  };

  const closeBulkPromotionModal = () => {
    if (bulkUpdating) {
      return;
    }

    setBulkModalOpen(false);
  };

  const submitBulkPromotion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError("");

    if (!bulkPromotionHasChanges) {
      setServerError("กรุณาเลือกชั้นปีก่อนหน้าและชั้นปีเป้าหมายให้ต่างกัน");
      return;
    }

    setBulkUpdating(true);

    try {
      const response = await api.post<BulkStudyYearUpdateResponse>("/api/admin/students/promote-study-year", {
        fromStudyYear: Number.parseInt(bulkFromStudyYear, 10),
        toStudyYear: Number.parseInt(bulkToStudyYear, 10),
      });
      const { updatedCount } = response.data;
      showSuccess(updatedCount > 0 ? `เลื่อนชั้นปีให้ ${updatedCount} คนแล้ว` : "ไม่มีนักศึกษาในชั้นปีนี้");
      setBulkModalOpen(false);
      refreshRoster();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "เลื่อนชั้นปีไม่สำเร็จ ลองใหม่อีกครั้ง"));
    } finally {
      setBulkUpdating(false);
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
      activeNav="students"
      onLogout={handleLogout}
      title="จัดการนักศึกษา"
    >
      <RoleToast
        open={showSuccessPopup}
        title={successMessage}
        description={
          successTemporaryPassword ? `รหัสผ่านชั่วคราว: ${successTemporaryPassword}` : undefined
        }
        tone="success"
        onClose={() => {
          setShowSuccessPopup(false);
          setSuccessTemporaryPassword("");
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteUser)}
        loading={Boolean(pendingDeleteUser && deletingId === pendingDeleteUser.id)}
        placement="admin-content"
        title="ลบบัญชีนักศึกษา?"
        description={
          pendingDeleteUser
            ? `${pendingDeleteUser.name} (${pendingDeleteUser.studentId || pendingDeleteUser.email || pendingDeleteUser.id}) จะถูกลบถาวรและกู้คืนไม่ได้`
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

      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-bold text-slate-800">จัดการนักศึกษา</h2>
            <p className="mt-1 text-sm text-slate-500">ดูแลบัญชีนักศึกษาโดยเฉพาะ แยกออกจากบุคลากรเพื่อให้ค้นหา แก้ไข และตรวจสอบได้ง่ายขึ้น</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
            <button
              type="button"
              onClick={openBulkPromotionModal}
              className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
            >
              เลื่อนชั้นปีแบบกลุ่ม
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              เพิ่มนักศึกษาใหม่
            </button>
          </div>
        </div>

        {serverError ? <InlineAlert className="p-4">{serverError}</InlineAlert> : null}
        {rosterError ? (
          <InlineAlert className="p-4">
            {rosterError} <button type="button" className="font-semibold underline" onClick={refreshRoster}>ลองใหม่</button>
          </InlineAlert>
        ) : null}

        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50 p-4 md:flex-row md:items-center">
            <RosterSearchInput
              value={searchKeyword}
              onChange={(value) => { setSearchKeyword(value); setCurrentPage(1); }}
              placeholder="ค้นหาชื่อ, อีเมล, รหัสนักศึกษา, เซค..."
              aria-label="ค้นหานักศึกษา"
            />
            <RosterToolbarEnd>
              <RosterSelectFilter
                value={yearFilter}
                onChange={(value) => { setYearFilter(value); setCurrentPage(1); }}
                aria-label="กรองชั้นปี"
                selectClassName="w-[133px]"
              >
                <option value="ALL">ทุกชั้นปี</option>
                {yearOptions.map((year) => (
                  <option key={year} value={String(year)}>
                    ชั้นปี {year}
                  </option>
                ))}
              </RosterSelectFilter>
              <RosterSelectFilter
                value={statusFilter}
                onChange={(value) => { setStatusFilter(value as StatusFilter); setCurrentPage(1); }}
                aria-label="กรองสถานะ"
              >
                <option value="ALL">ทุกสถานะ</option>
                <option value="active">ใช้งาน</option>
                <option value="inactive">ระงับ</option>
                <option value="expiring">ใกล้ถูกลบ (30 วัน)</option>
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </div>

          {loadingUsers && hasRequestedPage && <LoadingStatus />}
          <div className="relative overflow-hidden" aria-busy={loadingUsers && hasRequestedPage || undefined}>
            {showRosterPreview ? (
              <InlineLoader variant="table" label="กำลังโหลดข้อมูลนักศึกษา" className={paginatedUsers.length > 0 ? "absolute inset-x-0 top-0" : ""} />
            ) : !rosterError && paginatedUsers.length === 0 ? (
              <p role="status" className="px-5 py-10 text-center text-sm text-slate-500">ไม่พบนักศึกษา</p>
            ) : null}
            {paginatedUsers.length > 0 && <div className={`divide-y divide-slate-100 md:hidden ${showRosterPreview ? "invisible" : ""}`}>
              {paginatedUsers.map((managedUser, index) => {
                return (
                  <div key={managedUser.id} className="min-h-[152px] space-y-3 px-4 py-4">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">ลำดับที่ {startItemIndex + index + 1}</p>
                      <p className="mt-0.5 font-medium text-slate-900">{managedUser.name}</p>
                    </div>

                    <div className="space-y-2 text-sm">
                      <div>
                        <p className="text-xs text-slate-500">รหัสนักศึกษา</p>
                        <p className="mt-0.5 font-mono text-sm text-slate-700">{managedUser.studentId || "-"}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-slate-500">ชั้นปี</p>
                          <p className="mt-0.5 text-slate-700">{managedUser.studyYear || "-"}</p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">เซค</p>
                          <p className="mt-0.5 truncate text-slate-700">{managedUser.section || "-"}</p>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">อีเมล</p>
                        <p className="mt-0.5 truncate text-slate-700">{managedUser.email || "-"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">อาจารย์ที่ปรึกษา</p>
                        <p className="mt-0.5 truncate text-slate-700">{managedUser.advisorName || "ยังไม่กำหนด"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">ผู้สอนที่มอบหมาย</p>
                        <p className="mt-0.5 truncate text-slate-700">
                          {managedUser.instructorNames?.length ? managedUser.instructorNames.join(", ") : "ยังไม่กำหนด"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${managedUser.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                        <span className={`mr-1.5 h-1.5 w-1.5 rounded-full ${managedUser.status === "active" ? "bg-emerald-500" : "bg-slate-400"}`} />
                        {managedUser.status === "active" ? "ใช้งาน" : "ระงับ"}
                      </span>
                      <DeletionDate value={managedUser.deletionDate} />
                      <button type="button" onClick={() => openEditModal(managedUser)} className={UI_ACTION_PRIMARY_COMPACT}>
                        <Pencil className="h-3.5 w-3.5" />
                        แก้ไข
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>}

            {paginatedUsers.length > 0 && <div role="region" aria-label="ตารางทะเบียนนักศึกษา" tabIndex={0} className={`hidden overflow-x-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700 md:block ${showRosterPreview ? "invisible" : ""}`}>
              <table className="w-full min-w-[920px] table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-20" />
                  <col className="w-[22%]" />
                  <col className="w-[12%]" />
                  <col className="w-[8%]" />
                  <col className="w-[12%]" />
                  <col className="w-[20%]" />
                  <col className="w-[14%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-6 py-4 text-center font-medium">ลำดับ</th>
                    <th className="px-6 py-4 font-medium">ชื่อ-นามสกุล</th>
                    <th className="px-3 py-4 font-medium">รหัสนักศึกษา</th>
                    <th className="px-3 py-4 text-center font-medium">ชั้นปี</th>
                    <th className="px-3 py-4 text-center font-medium">เซค</th>
                    <th className="px-6 py-4 font-medium">อีเมล</th>
                    <th className="px-3 py-4 text-center font-medium">สถานะ</th>
                    <th className="px-6 py-4 text-right font-medium">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedUsers.map((managedUser, index) => {
                    return (
                      <tr key={managedUser.id} className="transition-colors hover:bg-slate-50">
                        <td className="px-6 py-4 text-center text-slate-500">{startItemIndex + index + 1}</td>
                        <td className="px-6 py-4 font-medium text-slate-900">
                          <p className="truncate">{managedUser.name}</p>
                          <p className="mt-1 truncate text-xs font-normal text-slate-500">
                            Advisor: {managedUser.advisorName || "Unassigned"}
                            {managedUser.instructorNames?.length ? ` · ผู้สอน: ${managedUser.instructorNames.join(", ")}` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-4 font-mono text-sm text-slate-700 whitespace-nowrap">{managedUser.studentId || "-"}</td>
                        <td className="px-3 py-4 text-center text-slate-700">{managedUser.studyYear || "-"}</td>
                        <td className="px-3 py-4 text-center text-slate-500">
                          <p className="truncate">{managedUser.section || "-"}</p>
                        </td>
                        <td className="px-6 py-4 text-slate-500">
                          <p className="truncate">{managedUser.email || "-"}</p>
                        </td>
                        <td className="px-3 py-4 text-center">
                          <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${managedUser.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                            <span className={`mr-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${managedUser.status === "active" ? "bg-emerald-500" : "bg-slate-400"}`} />
                            {managedUser.status === "active" ? "ใช้งาน" : "ระงับ"}
                          </span>
                          <DeletionDate value={managedUser.deletionDate} />
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button type="button" onClick={() => openEditModal(managedUser)} className={UI_ACTION_PRIMARY_COMPACT}>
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
            pending={loadingUsers}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            onPrev={() => setCurrentPage(Math.max(1, visiblePage - 1))}
            onNext={() => setCurrentPage(Math.min(totalPages, visiblePage + 1))}
          />
        </div>
      </div>

      <BodyPortal>
      <>
      <DialogBackdrop
        className={`fixed inset-0 z-[220] bg-slate-900/40 transition-opacity duration-200 ${
          modalOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <div className="pointer-events-none fixed inset-0 z-[230] flex items-center justify-center overflow-hidden p-4 sm:p-6">
        <div
          className={`flex min-h-0 max-h-[calc(100dvh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_48px_-20px_rgba(15,23,42,0.35),0_8px_16px_-8px_rgba(15,23,42,0.12)] transition-all duration-200 ${
            modalOpen ? "pointer-events-auto scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <div className="relative shrink-0 border-b border-slate-100 bg-white px-6 py-4 pr-16">
            <h3 className="text-lg font-bold tracking-tight text-slate-900">{modalMode === "add" ? "เพิ่มบัญชีนักศึกษาใหม่" : "แก้ไขข้อมูลนักศึกษา"}</h3>
            <button type="button" onClick={closeModal} className={UI_DIALOG_CLOSE} aria-label="ปิด">
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <form className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 sm:p-6 lg:grid-cols-2" onSubmit={saveUser}>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">ประเภทผู้ใช้</label>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">นักศึกษา</div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                รหัสนักศึกษา <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={formStudentId}
                onChange={(event) => {
                  setFormStudentId(formatStudentIdInput(event.target.value));
                  setFormErrors((current) => ({ ...current, studentId: "" }));
                }}
                required
                className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                  formErrors.studentId
                    ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                    : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                }`}
                placeholder="เช่น 663380595-6"
              />
              {formErrors.studentId && <p className="mt-1 text-xs text-red-500">{formErrors.studentId}</p>}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                ชื่อ-นามสกุล <span className="text-red-500">*</span>
              </label>
              <input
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
              {formErrors.name && <p className="mt-1 text-xs text-red-500">{formErrors.name}</p>}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">อีเมล</label>
              <input
                type="email"
                value={formEmail}
                onChange={(event) => {
                  setFormEmail(event.target.value);
                  setFormErrors((current) => ({ ...current, email: "" }));
                }}
                className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                  formErrors.email
                    ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                    : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                }`}
                placeholder="example@nucare.local"
              />
              {formErrors.email && <p className="mt-1 text-xs text-red-500">{formErrors.email}</p>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  ชั้นปี <span className="text-red-500">*</span>
                </label>
                <select
                  value={formStudyYear}
                  onChange={(event) => {
                    setFormStudyYear(event.target.value);
                    setFormErrors((current) => ({ ...current, studyYear: "" }));
                  }}
                  className={`w-full rounded-lg border bg-white px-4 py-2.5 text-sm outline-none transition-all ${
                    formErrors.studyYear
                      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                      : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                  }`}
                >
                  {STUDY_YEAR_OPTIONS.map((studyYear) => (
                    <option key={studyYear} value={studyYear}>
                      ชั้นปี {studyYear}
                    </option>
                  ))}
                </select>
                {formErrors.studyYear && <p className="mt-1 text-xs text-red-500">{formErrors.studyYear}</p>}
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  เซค (section) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={formSection}
                  onChange={(event) => {
                    setFormSection(event.target.value);
                    setFormErrors((current) => ({ ...current, section: "" }));
                  }}
                  required
                  className={`w-full rounded-lg border px-4 py-2.5 text-sm outline-none transition-all ${
                    formErrors.section
                      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500"
                      : "border-gray-300 focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                  }`}
                  placeholder="เช่น A หรือ 01"
                />
                {formErrors.section && <p className="mt-1 text-xs text-red-500">{formErrors.section}</p>}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">อาจารย์ที่ปรึกษา</label>
              <select
                value={formAdvisorId}
                onChange={(event) => setFormAdvisorId(event.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
              >
                <option value="">ยังไม่กำหนด</option>
                {advisorOptions.map((advisor) => (
                  <option key={advisor.id} value={advisor.id}>
                    {advisor.name}
                    {advisor.employeeId ? ` (${advisor.employeeId})` : ""}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">เปลี่ยนหรือถอดอาจารย์ที่ปรึกษาได้จากฟอร์มนี้</p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">สถานะ</label>
              <select
                value={formStatus}
                onChange={(event) => setFormStatus(event.target.value as UserStatus)}
                className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
              >
                <option value="active">ใช้งาน</option>
                <option value="inactive">ระงับ</option>
              </select>
              {formStatus === "inactive" ? (
                <p className="mt-1 text-xs leading-5 text-slate-500">บัญชีที่ระงับครบ 2 ปีจะถูกลบถาวรพร้อมประวัติทั้งหมด</p>
              ) : null}
            </div>

            {modalMode === "edit" && editingManagedUser ? (
              <section aria-labelledby="delete-account-heading" className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between lg:col-span-2">
                <div className="min-w-0">
                  <h3 id="delete-account-heading" className="text-sm font-semibold text-slate-900">ลบบัญชี</h3>
                  <p className="mt-0.5 text-xs leading-5 text-slate-500">ลบถาวรและกู้คืนไม่ได้ บัญชีที่มีประวัติในระบบให้เปลี่ยนสถานะเป็นระงับแทน</p>
                </div>
                <button
                  type="button"
                  disabled={deletingId === editingManagedUser.id}
                  onClick={() => handleDeleteUser(editingManagedUser)}
                  className={`${UI_BUTTON_DANGER} w-full shrink-0 sm:w-auto`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {deletingId === editingManagedUser.id ? "กำลังลบ..." : "ลบบัญชีนักศึกษา"}
                </button>
              </section>
            ) : null}

            <div className="flex justify-center gap-3 pt-2 lg:col-span-2">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={submitting || !canSubmit}
                className="inline-flex min-w-[124px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60"
              >
                <ConfirmSubmitLabel busy={submitting}>
                  {submitting ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
                </ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </div>
      </div>
      </>
      </BodyPortal>

      <BodyPortal>
      <>
      <DialogBackdrop
        className={`fixed inset-0 z-[240] bg-slate-900/40 transition-opacity duration-200 ${
          bulkModalOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <div className="pointer-events-none fixed inset-0 z-[250] flex items-center justify-center overflow-hidden p-4 sm:p-6">
        <div
          className={`flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_48px_-20px_rgba(15,23,42,0.35),0_8px_16px_-8px_rgba(15,23,42,0.12)] transition-all duration-200 ${
            bulkModalOpen ? "pointer-events-auto scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <div className="relative shrink-0 border-b border-slate-100 bg-white px-6 py-4 pr-16">
            <div className="min-w-0 pr-2">
              <h3 className="text-lg font-bold tracking-tight text-slate-900">เลื่อนชั้นปีแบบกลุ่ม</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">เลือกชั้นปีก่อนหน้าและชั้นปีเป้าหมายเพื่ออัปเดตทีเดียวหลายคน</p>
            </div>
            <button type="button" onClick={closeBulkPromotionModal} className={UI_DIALOG_CLOSE} aria-label="ปิด">
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <form className="min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6" onSubmit={submitBulkPromotion}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">จากชั้นปี</label>
                <select
                  value={bulkFromStudyYear}
                  onChange={(event) => setBulkFromStudyYear(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                >
                  {studentCountsByStudyYear.map((item) => (
                    <option key={item.studyYear} value={item.studyYear}>
                      ชั้นปี {item.studyYear} ({item.count} คน)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">เป็นชั้นปี</label>
                <select
                  value={bulkToStudyYear}
                  onChange={(event) => setBulkToStudyYear(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900"
                >
                  {STUDY_YEAR_OPTIONS.map((studyYear) => (
                    <option key={studyYear} value={studyYear}>
                      ชั้นปี {studyYear}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <InlineAlert tone="info">
              จะอัปเดตนักศึกษาชั้นปี <span className="font-semibold">{bulkFromStudyYear}</span> จำนวน{" "}
              <span className="font-semibold">{bulkPromotionMatchCount}</span> คน ให้เป็นชั้นปี{" "}
              <span className="font-semibold">{bulkToStudyYear}</span>
            </InlineAlert>

            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={closeBulkPromotionModal}
                className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={bulkUpdating || !bulkPromotionHasChanges}
                className="inline-flex min-w-[148px] items-center justify-center rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60"
              >
                {bulkUpdating ? <span className="loader h-4 w-4"></span> : "ยืนยันการเลื่อนชั้นปี"}
              </button>
            </div>
          </form>
        </div>
      </div>
      </>
      </BodyPortal>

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
