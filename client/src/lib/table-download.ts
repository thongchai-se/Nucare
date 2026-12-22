/** เลือกเฉพาะรายการในผลกรองปัจจุบัน ถ้าไม่มีรายการที่ติ๊กไว้ให้ใช้ทั้งผลกรอง */
export function getTableDownloadSelection<Row>(rows: Row[], selectedIds: ReadonlySet<string>, getId: (row: Row) => string) {
  const selected = rows.filter((row) => selectedIds.has(getId(row)));
  return selected.length > 0
    ? { rows: selected, automatic: false }
    : { rows, automatic: rows.length > 0 };
}

/** กรองคะแนนและคำตอบด้วยรหัสชุดเดียวกัน และปฏิเสธเมื่อรายการที่ยืนยันไว้หายไป */
export function filterResponseDownload<Response, Answer extends { responseId: string }>(
  responses: Response[],
  answers: Answer[],
  selectedIds: ReadonlySet<string>,
  responseId: (row: Response) => string,
) {
  const selected = responses.filter((row) => selectedIds.has(responseId(row)));
  if (selected.length === 0 || selected.length !== selectedIds.size) return null;

  return { responses: selected, answers: answers.filter((answer) => selectedIds.has(answer.responseId)) };
}
