import type { WelfareReferralStatus, WelfareTask } from "./types";

/** กรองเคสตามสถานะและคำค้น — O(n) */
export function filterWelfareTasks(
  tasks: WelfareTask[],
  status: WelfareReferralStatus,
  searchQuery: string,
): WelfareTask[] {
  const keyword = searchQuery.trim().toLowerCase();

  return tasks.filter((task) => {
    if (task.referralStatus !== status) return false;
    if (!keyword) return true;
    return [task.studentName, task.studentCode, task.title, task.owner, task.acceptedByName, task.note, task.year]
      .join(" ")
      .toLowerCase()
      .includes(keyword);
  });
}
