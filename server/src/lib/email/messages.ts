/** ข้อความอีเมลธุรกรรมที่ใช้ซ้ำ — ใส่ env แล้วส่งได้ทันทีผ่าน notifyUser */

/** ไม่ส่งชื่อ รหัส แบบประเมิน หรือรายละเอียดของผลออกทางอีเมล */
export const screeningFollowUp = {
  title: "มีผลประเมินที่ต้องติดตาม",
  message: "กรุณาเข้าสู่ระบบ NUCare เพื่อติดตามผลประเมิน",
};

/** คำตอบรายข้อที่ต้องมีคนติดต่อโดยเร็ว ไม่บอกว่าเป็นคำตอบเรื่องใด */
export const urgentScreeningFollowUp = {
  title: "ติดต่อนักศึกษาโดยเร็ว",
  message: "มีคำตอบในแบบประเมินที่ต้องติดต่อนักศึกษาโดยเร็ว ดูได้ที่ผลที่ควรทบทวน",
};

/** นักศึกษาเขียนขอความช่วยเหลือในแบบประเมิน เนื้อหาอยู่ในคิวเท่านั้น */
export const helpRequestFollowUp = {
  title: "นักศึกษาขอความช่วยเหลือ",
  message: "มีนักศึกษาเขียนขอความช่วยเหลือในแบบประเมิน ดูข้อความได้ที่ผลที่ควรทบทวน",
};

export function buildStudentCounselingRequestEmail(input: {
  studentName: string;
  studentIdLabel: string | null;
  note: string | null;
}): { subject: string; text: string; html: string } {
  const who = input.studentIdLabel
    ? `${input.studentName} (${input.studentIdLabel})`
    : input.studentName;
  const subject = `[NUCARE] นักศึกษาขอนัดผู้เชี่ยวชาญสุขภาพจิต — ${input.studentName}`;
  const text = [
    `เรียน ทีมสุขภาพจิต`,
    ``,
    `นักศึกษา ${who} ขอนัดพบผู้เชี่ยวชาญสุขภาพจิตผ่านระบบ`,
    input.note ? `รายละเอียดจากนักศึกษา: ${input.note}` : null,
    ``,
    `กรุณาเข้าสู่ระบบ NUCARE เพื่อรับคิวและนัดหมาย`,
    ``,
    `— NUCARE`,
  ]
    .filter((line) => line !== null)
    .join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">นักศึกษาขอนัดผู้เชี่ยวชาญสุขภาพจิต</h2>
      <p>นักศึกษา <strong>${escapeHtml(who)}</strong> ส่งคำขอพบผู้เชี่ยวชาญผ่านระบบ</p>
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
