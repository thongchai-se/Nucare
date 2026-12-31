import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { buildUserHasRoleWhere, managedStaffRoleValues } from "./roles";
import { upcomingDeletionWhere } from "./account-retention";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";

const urlInteger = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number).pipe(z.number().int());
const filters = {
  search: z.string().trim().max(120).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  page: urlInteger.pipe(z.number().min(1).max(Number.MAX_SAFE_INTEGER)).default(1),
  pageSize: urlInteger.pipe(z.number().min(1).max(100)).default(16),
};

export const adminRosterQuerySchema = z.discriminatedUnion("directory", [
  z.object({
    ...filters,
    directory: z.literal("students"),
    status: z.enum(["active", "inactive", "expiring"]).optional(),
    year: urlInteger.pipe(z.number().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR)).optional(),
  }).strict(),
  z.object({
    ...filters,
    directory: z.literal("staff"),
    role: z.enum(managedStaffRoleValues).optional(),
  }).strict(),
]);

const staffSearchLabels = {
  [Role.STUDENT_DEVELOPMENT]: "งานพัฒนานักศึกษา",
  [Role.ADMIN]: "ผู้ดูแลระบบ",
  [Role.ADVISOR]: "อาจารย์ที่ปรึกษา",
  [Role.INSTRUCTOR]: "อาจารย์ที่ปรึกษา",
  [Role.EXECUTIVE]: "ผู้บริหาร",
  [Role.MENTAL_HEALTH]: "ผู้เชี่ยวชาญ",
};

/** ใช้ตัวกรองชุดเดียวกับทั้งรายการและจำนวนผลลัพธ์ของทะเบียน */
export function buildAdminRosterWhere(
  query: z.infer<typeof adminRosterQuerySchema>,
  actorUserId: string,
): Prisma.UserWhereInput {
  const clauses: Prisma.UserWhereInput[] = [{ id: { not: actorUserId } }];
  if (query.status === "expiring") clauses.push(upcomingDeletionWhere());
  else if (query.status) clauses.push({ isActive: query.status === "active" });

  if (query.directory === "students") {
    clauses.push({ role: Role.STUDENT });
    if (query.year !== undefined) clauses.push({ studyYear: query.year });
  } else {
    clauses.push({ role: { not: Role.STUDENT } });
    if (query.role) clauses.push(buildUserHasRoleWhere(query.role));
  }

  if (query.search) {
    const text = { contains: query.search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const searchable: Prisma.UserWhereInput[] = [{ name: text }, { email: text }];
    if (query.directory === "students") {
      searchable.push(
        { studentId: text },
        { section: text },
        { program: text },
        { studentAssignments: { some: { isActive: true, advisor: { name: text } } } },
        { studentInstructorAssignments: { some: { isActive: true, instructor: { name: text } } } },
      );
      const year = Number(query.search);
      if (Number.isInteger(year) && year >= MIN_STUDY_YEAR && year <= MAX_STUDY_YEAR) {
        searchable.push({ studyYear: year });
      }
      if (/^\d{10}$/.test(query.search)) {
        searchable.push({ studentId: `${query.search.slice(0, 9)}-${query.search.slice(9)}` });
      }
    } else {
      searchable.push({ employeeId: text });
      const keyword = query.search.toLowerCase();
      for (const role of managedStaffRoleValues) {
        if (staffSearchLabels[role].includes(keyword) || role.toLowerCase().includes(keyword)) {
          searchable.push(buildUserHasRoleWhere(role));
        }
      }
    }
    clauses.push({ OR: searchable });
  }

  return { AND: clauses };
}
