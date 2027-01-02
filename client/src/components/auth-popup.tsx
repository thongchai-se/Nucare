"use client";

import { FormEvent, useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowRight, Eye, EyeOff, GraduationCap, Lock, User, X } from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { AppBrand } from "@/components/app-brand";
import { DialogBackdrop } from "@/components/ui/dialog-backdrop";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getLoginErrorMessage, INVALID_LOGIN_CREDENTIALS } from "@/lib/auth-login";
import { getPostLoginPath } from "@/lib/auth-routes";
import api from "@/lib/axios";
import { getSsoErrorMessage, rememberSsoNextPath, SSO_START_PATH, type LoginOptions } from "@/lib/sso-login";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { facultyFullName } from "@/lib/brand";
import { UI_DIALOG_CLOSE } from "@/lib/ui-classes";

type AuthPopupProps = {
  isOpen: boolean;
  nextPath: string | null;
  ssoStatus: string | null;
  onClose: () => void;
  fallbackFocusRef?: RefObject<HTMLButtonElement | null>;
};

const STUDENT_ID_PATTERN = /^\d{9}-\d$/;
const STUDENT_ID_FORMAT_MESSAGE = "รหัสนักศึกษาต้องอยู่ในรูปแบบ 663380696-6";

const formatStudentIdentifier = (value: string): string => {
  const compact = value.replace(/\s+/g, "");
  const onlyDigits = compact.replace(/\D/g, "").slice(0, 10);

  if (onlyDigits.length <= 9) {
    return onlyDigits;
  }

  return `${onlyDigits.slice(0, 9)}-${onlyDigits.slice(9)}`;
};

export default function AuthPopup({ isOpen, nextPath, ssoStatus, onClose, fallbackFocusRef }: AuthPopupProps) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(isOpen);
  useDialogFocus(panelRef, isOpen, onClose, fallbackFocusRef);
  const { login } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isLoginLoading, setIsLoginLoading] = useState(false);
  const [isSsoLoading, setIsSsoLoading] = useState(false);
  const [options, setOptions] = useState<LoginOptions | null>(null);

  const resetPopupState = () => {
    setShowPassword(false);
    setIdentifier("");
    setPassword("");
    setLoginError("");
    setIsLoginLoading(false);
    setIsSsoLoading(false);
  };

  useEffect(() => {
    if (!isOpen) {
      resetPopupState();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    // เซิร์ฟเวอร์ยังเป็นผู้บังคับโหมดจริง หากอ่านไม่ได้ให้แสดงแบบรหัสผ่านตามค่าเริ่มต้น
    api.get<LoginOptions>("/api/auth/login-options", { timeout: 10_000 })
      .then(({ data }) => { if (active) setOptions(data); })
      .catch(() => { if (active) setOptions({ password: true, sso: false }); });
    return () => { active = false; };
  }, [isOpen]);

  useEffect(() => {
    // ปุ่มย้อนกลับของเบราว์เซอร์อาจคืนหน้าที่ค้างสถานะกำลังโหลด
    const restore = () => setIsSsoLoading(false);
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  const startSso = () => {
    setIsSsoLoading(true);
    rememberSsoNextPath(nextPath, window.sessionStorage);
    window.location.assign(SSO_START_PATH);
  };

  const handleIdentifierChange = (value: string): void => {
    const compact = value.replace(/\s+/g, "");

    if (compact.includes("@")) {
      setIdentifier(compact);
      return;
    }

    if (/[A-Za-zก-๙]/.test(compact)) {
      setIdentifier(value);
      return;
    }

    setIdentifier(formatStudentIdentifier(value));
  };

  /** ใช้ปลายทางที่เลือกไว้ตั้งแต่เปิดล็อกอิน แล้วนำทางด้วยคุกกี้ของเซสชันใหม่ */
  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError("");

    if (isLoginLoading) {
      return;
    }

    const normalizedIdentifier = identifier.trim();
    const normalizedPassword = password.trim();

    if (!normalizedIdentifier || !normalizedPassword) {
      setLoginError(INVALID_LOGIN_CREDENTIALS);
      return;
    }

    const isStudentIdInput =
      !normalizedIdentifier.includes("@") && /^[0-9-]+$/.test(normalizedIdentifier);

    if (isStudentIdInput) {
      if (!STUDENT_ID_PATTERN.test(normalizedIdentifier)) {
        setLoginError(STUDENT_ID_FORMAT_MESSAGE);
        return;
      }
    }

    setIsLoginLoading(true);

    try {
      const loggedInUser = await login(normalizedIdentifier, normalizedPassword);
      const destination = getPostLoginPath(nextPath, loggedInUser);
      onClose();
      window.location.assign(destination);
    } catch (error) {
      setLoginError(getLoginErrorMessage(error));
    } finally {
      setIsLoginLoading(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  const errorMessage = loginError || getSsoErrorMessage(ssoStatus);
  /** เหลือปุ่มเดียว จัดกึ่งกลางแทนการชิดบนแบบฟอร์มรหัสผ่าน */
  const ssoOnly = options !== null && !options.password;

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center overflow-hidden p-4 sm:p-6">
      <DialogBackdrop />

      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="ui-dialog-enter relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-4xl flex-col overflow-x-hidden overflow-y-auto rounded-2xl bg-white shadow-[0_24px_48px_-20px_rgba(15,23,42,0.35),0_8px_16px_-8px_rgba(15,23,42,0.12)] sm:max-h-[calc(100dvh-2rem)] md:min-h-[34.25rem] md:flex-row md:overflow-hidden"
      >
        <button
          type="button"
          onClick={onClose}
          className={UI_DIALOG_CLOSE}
          aria-label="ปิดหน้าต่างเข้าสู่ระบบ"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="relative hidden flex-col justify-between overflow-hidden bg-blue-600 p-12 md:flex md:w-1/2">
          <div className="absolute inset-0 z-0 bg-gradient-to-br from-blue-600 to-indigo-800" />
          <div className="absolute right-[-10%] top-[-10%] h-64 w-64 rounded-full bg-white opacity-10" />
          <div className="absolute bottom-[-10%] left-[-10%] h-80 w-80 rounded-full bg-white opacity-10" />

          <div className="relative z-10">
            <div className="mb-8">
              <AppBrand markPriority tone="onDark" />
            </div>
            <h2 className="mb-4 text-3xl font-bold leading-tight text-white">
              ระบบดูแลและติดตาม
              <br />
              สุขภาพนักศึกษา
            </h2>
            <p className="text-sm leading-relaxed text-blue-100">
              {facultyFullName}
              <br />
              พื้นที่ปลอดภัยสำหรับทุกคน เพราะสุขภาพใจสำคัญไม่แพ้สุขภาพกาย ข้อมูลของคุณจะถูกเก็บรักษาเป็นความลับสูงสุด
            </p>
          </div>

          <div className="relative z-10 rounded-xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
            <p className="text-sm font-medium text-white">สุขภาพนักศึกษาที่ดี เริ่มต้นที่ความใส่ใจและการรับฟัง</p>
          </div>
        </div>

        <div className={`relative flex w-full flex-col justify-center p-6 sm:p-8 md:w-1/2 md:p-12 ${ssoOnly ? "" : "md:justify-start"}`}>
          <div className="mb-8 flex justify-center md:hidden">
            <AppBrand size="compact" />
          </div>

          <div className={`mb-8 text-center ${ssoOnly ? "" : "md:text-left"}`}>
            <h3 id={`${id}-title`} className="mb-2 text-3xl font-bold text-slate-800">เข้าสู่ระบบ</h3>
            <p className="text-sm text-slate-600">ระบบดูแลสุขภาพนักศึกษา {facultyFullName}</p>
          </div>

          {errorMessage ? <InlineAlert tone={!loginError && ssoStatus === "requested" ? "info" : "error"} className="mb-5 p-3">{errorMessage}</InlineAlert> : null}

          {!options ? <InlineLoader label="กำลังโหลด" /> : null}

          {options?.password ? <form className="space-y-5" onSubmit={handleLoginSubmit}>

            <div>
              <label htmlFor={`${id}-identifier`} className="mb-1.5 block text-sm font-medium text-slate-700">รหัสประจำตัว หรือ อีเมล</label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-600">
                  <User size={18} />
                </div>
                <input
                  id={`${id}-identifier`}
                  data-dialog-initial-focus
                  autoFocus
                  type="text"
                  value={identifier}
                  onChange={(event) => handleIdentifierChange(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="รหัสนักศึกษา หรือ อีเมล"
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor={`${id}-password`} className="mb-1.5 block text-sm font-medium text-slate-700">รหัสผ่าน</label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-600">
                  <Lock size={18} />
                </div>
                <input
                  id={`${id}-password`}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-10 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="******"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-600 hover:text-slate-600"
                  aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                >
                  {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoginLoading}
              className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-bold text-white shadow-sm ui-press ui-wave hover:bg-blue-700 disabled:cursor-not-allowed"
            >
              {isLoginLoading ? (
                <span className="loader h-5 w-5"></span>
              ) : (
                <>
                  เข้าสู่ระบบ <ArrowRight className="ui-arrow" size={18} aria-hidden />
                </>
              )}
            </button>
          </form> : null}
          {options?.sso ? (
            <div className={options.password ? "mt-5 border-t border-slate-200 pt-5" : ""}>
              <button
                type="button"
                data-dialog-initial-focus={ssoOnly ? "" : undefined}
                onClick={startSso}
                disabled={isSsoLoading || isLoginLoading}
                className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold ui-press disabled:cursor-not-allowed disabled:opacity-60 ${
                  options.password
                    ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                    : "bg-blue-600 text-white hover:bg-blue-700"
                }`}
              >
                <GraduationCap className="size-5 shrink-0" aria-hidden="true" />
                {isSsoLoading ? "กำลังไปหน้า KKU SSO…" : "เข้าสู่ระบบด้วย KKU SSO"}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
