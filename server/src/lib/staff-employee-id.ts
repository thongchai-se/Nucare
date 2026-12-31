import { Role, type Prisma } from "@prisma/client";
import type { ManagedStaffRole } from "./roles";

const staffEmployeeIdPrefixMap: Record<ManagedStaffRole | typeof Role.INSTRUCTOR, string> = {
  ADMIN: "ADM",
  ADVISOR: "ADV",
  EXECUTIVE: "EXE",
  INSTRUCTOR: "INS",
  MENTAL_HEALTH: "MHT",
  STUDENT_DEVELOPMENT: "SDV",
};

const EMPLOYEE_ID_SEQUENCE_PAD_LENGTH = 3;

const buildStaffEmployeeId = (prefix: string, sequence: number): string =>
  `${prefix}${String(sequence).padStart(EMPLOYEE_ID_SEQUENCE_PAD_LENGTH, "0")}`;

/** รหัสบุคลากรถัดไปของบทบาทหลัก ผู้เรียกต้องลองใหม่เมื่อรหัสซ้ำจากคำขอพร้อมกัน */
export const generateNextStaffEmployeeId = async (
  tx: Prisma.TransactionClient,
  role: ManagedStaffRole
): Promise<string> => {
  const prefix = staffEmployeeIdPrefixMap[role];
  const existingUsers = await tx.user.findMany({
    where: {
      role,
      employeeId: {
        not: null,
      },
    },
    select: {
      employeeId: true,
    },
  });

  let maxSequence = 0;

  for (const user of existingUsers) {
    const normalizedEmployeeId = user.employeeId?.trim().toUpperCase() || "";
    const match = new RegExp(`^${prefix}(\\d+)$`).exec(normalizedEmployeeId);
    if (!match) {
      continue;
    }

    const sequence = Number.parseInt(match[1], 10);
    if (Number.isFinite(sequence)) {
      maxSequence = Math.max(maxSequence, sequence);
    }
  }

  return buildStaffEmployeeId(prefix, maxSequence + 1);
};
