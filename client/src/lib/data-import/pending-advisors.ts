import { stripKnownNamePrefix } from "@/lib/name-prefix";
import { extractStaffStep, type ParsedPair, type RawSheet } from "./parse-roster";

const advisorKey = (name: string) =>
  stripKnownNamePrefix(name).replace(/\s+/g, "").toLowerCase();

/** อาจารย์ในชีตรายชื่อที่ยังไม่มีอีเมล จึงยังไม่มีบัญชีให้จับคู่ */
export const findAdvisorsWithoutEmail = (
  sheets: readonly RawSheet[],
): Set<string> =>
  new Set(
    extractStaffStep(sheets)
      .staff.filter((person) => !person.email && person.name)
      .map((person) => advisorKey(person.name)),
  );

/**
 * แยกแถวจับคู่ที่รออีเมลอาจารย์ออกจากข้อผิดพลาดที่ต้องแก้ไฟล์
 * — ข้ามเฉพาะแถวที่เซิร์ฟเวอร์หาอาจารย์ไม่พบ และชื่อนั้นอยู่ในรายชื่อที่ยังไม่มีอีเมล
 *   ชื่อที่พิมพ์ผิดหรือปัญหาอื่นยังเป็นข้อผิดพลาดเหมือนเดิม
 */
export const splitWaitingPairs = <
  PairError extends { index: number; field: string },
>(
  pairs: readonly ParsedPair[],
  errors: readonly PairError[],
  advisorsWithoutEmail: ReadonlySet<string>,
): {
  ready: ParsedPair[];
  waiting: { advisorName: string; studentCount: number }[];
  blocking: PairError[];
} => {
  const waitingIndexes = new Set<number>();
  const countByAdvisor = new Map<string, number>();
  const blocking: PairError[] = [];
  for (const error of errors) {
    const pair = pairs[error.index];
    if (
      error.field !== "advisorName" ||
      !pair ||
      !advisorsWithoutEmail.has(advisorKey(pair.advisorName))
    ) {
      blocking.push(error);
      continue;
    }
    waitingIndexes.add(error.index);
    countByAdvisor.set(
      pair.advisorName,
      (countByAdvisor.get(pair.advisorName) ?? 0) + 1,
    );
  }
  return {
    ready: pairs.filter((_, index) => !waitingIndexes.has(index)),
    waiting: [...countByAdvisor].map(([advisorName, studentCount]) => ({
      advisorName,
      studentCount,
    })),
    blocking,
  };
};
