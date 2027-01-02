"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AxiosError } from "axios";
import type { User } from "@/types/auth";
import api from "@/lib/axios";
import { clearSurveyDrafts } from "@/lib/student-survey-draft";
import { setVisibleInterval } from "@/lib/visible-interval";

const AUTH_EXPIRED_EVENT = "nucare:auth-expired";
const SESSION_CHECK_INTERVAL_MS = 60 * 1000;

type AuthContextValue = {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const isTransientSessionError = (error: unknown): boolean => {
  const axiosError = error as AxiosError | undefined;
  if (!axiosError?.response) {
    return true;
  }

  // 429 คือส่งคำขอถี่เกินไป ไม่ได้แปลว่าหมดสิทธิ์เข้าใช้
  return [409, 429].includes(axiosError.response.status) || axiosError.response.status >= 500;
};

const getSessionUser = async (): Promise<User | null> => {
  try {
    const response = await api.get<{ user: User | null }>("/api/auth/session", { timeout: 15_000 });
    return response.data.user;
  } catch (error) {
    if ((error as AxiosError | undefined)?.response?.status !== 409) throw error;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const response = await api.get<{ user: User | null }>("/api/auth/session", { timeout: 15_000 });
    return response.data.user;
  }
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refreshAuth = useCallback(async () => {
    try {
      const currentUser = await getSessionUser();
      // คง reference เดิมถ้าข้อมูลสำคัญไม่เปลี่ยน — กันหน้าอื่นรีเฟรชข้อมูลซ้ำทุกครั้งที่เช็ค session
      setUser((previous) => {
        if (!currentUser) {
          return null;
        }
        if (
          previous &&
          previous.id === currentUser.id &&
          previous.role === currentUser.role &&
          previous.name === currentUser.name &&
          previous.email === currentUser.email &&
          previous.phone === currentUser.phone &&
          previous.guardianPhone === currentUser.guardianPhone &&
          previous.image === currentUser.image &&
          previous.roles.join("|") === currentUser.roles.join("|")
        ) {
          return previous;
        }
        return currentUser;
      });
    } catch (error) {
      // Keep the existing session on transient Vercel/proxy failures so we do not
      // bounce /dashboard <-> login while cookies are still present.
      if (isTransientSessionError(error) && userRef.current) {
        return;
      }

      setUser(null);
    }
  }, []);

  useEffect(() => {
    const hydrateAuth = async () => {
      setLoading(true);
      await refreshAuth();
      setLoading(false);
    };

    void hydrateAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const handleAuthExpired = () => {
      setUser(null);
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }

    const runSessionCheck = () => {
      void refreshAuth();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        runSessionCheck();
      }
    };

    const clearPoll = setVisibleInterval(runSessionCheck, SESSION_CHECK_INTERVAL_MS);
    window.addEventListener("focus", runSessionCheck);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearPoll();
      window.removeEventListener("focus", runSessionCheck);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, refreshAuth]);

  const login = useCallback(async (identifier: string, password: string) => {
    const { data } = await api.post<{ user: User }>("/api/auth/login", { identifier, password }, { timeout: 15_000 });
    if (!data?.user) throw new Error("Login response missing user");
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      clearSurveyDrafts(window.sessionStorage);
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      logout,
      refreshAuth,
    }),
    [user, loading, login, logout, refreshAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
};

/** ชื่อผู้ที่เข้าสู่ระบบอยู่ สำหรับแสดงผล คืน null เมื่ออยู่นอก AuthProvider หรือยังไม่เข้าสู่ระบบ */
export const useViewerName = (): string | null => useContext(AuthContext)?.user?.name ?? null;
