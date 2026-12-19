/** ข้อความอีเมลธุรกรรมที่ใช้ซ้ำ — ใส่ env แล้วส่งได้ทันทีผ่าน notifyUser */

/** ไม่ส่งชื่อ รหัส แบบประเมิน หรือรายละเอียดของผลออกทางอีเมล */
export const screeningFollowUp = {
  title: "มีผลประเมินที่ต้องติดตาม",
  message: "กรุณาเข้าสู่ระบบ NUCare เพื่อติดตามผลประเมิน",
};

export function buildStudentCounselingRequestEmail(input: {
  studentName: string;
  studentIdLabel: string | null;
  note: string | null;
}): { subject: string; text: string; html: string } {
  const who = input.studentIdLabel
    ? `${input.studentName} (${input.studentIdLabel})`
    : input.studentName;
  const subject = `[NUCARE] นิสิตขอนัดผู้เชี่ยวชาญสุขภาพจิต — ${input.studentName}`;
  const text = [
    `เรียน ทีมสุขภาพจิต`,
    ``,
    `นิสิต ${who} ขอนัดพบผู้เชี่ยวชาญสุขภาพจิตผ่านระบบ`,
    input.note ? `รายละเอียดจากนิสิต: ${input.note}` : null,
    ``,
    `กรุณาเข้าสู่ระบบ NUCARE เพื่อรับคิวและนัดหมาย`,
    ``,
    `— NUCARE`,
  ]
    .filter((line) => line !== null)
    .join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">นิสิตขอนัดผู้เชี่ยวชาญสุขภาพจิต</h2>
      <p>นิสิต <strong>${escapeHtml(who)}</strong> ส่งคำขอพบผู้เชี่ยวชาญผ่านระบบ</p>
      ${input.note ? `<p>รายละเอียด: ${escapeHtml(input.note)}</p>` : ""}
      <p>กรุณาเข้าสู่ระบบ NUCARE เพื่อรับคิวและนัดหมาย</p>
    </div>
  `;
  return { subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
