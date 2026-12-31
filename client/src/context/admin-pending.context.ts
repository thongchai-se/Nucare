"use client";

import { createContext, useContext } from "react";

/** จำนวนเรื่องที่รอแอดมินตัดสิน โหลดครั้งเดียวที่ AdminShell */
export type AdminPendingCounts = { "access-requests": number; "privacy-requests": number };

export const NO_ADMIN_PENDING: AdminPendingCounts = { "access-requests": 0, "privacy-requests": 0 };
export const AdminPendingContext = createContext<AdminPendingCounts>(NO_ADMIN_PENDING);
export const useAdminPending = () => useContext(AdminPendingContext);
