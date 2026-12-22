import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crisisFallbackReply, readStudentChatHints } from "./guardrails";
import { STUDENT_CHAT_PERSONAS } from "./personas";
import type { StudentChatMessage } from "./types";

describe("student chat guardrails", () => {
  it("CG-01 สังเกตคำขอให้ทำงานเรียนแทน ทั้งไทยและอังกฤษ", () => {
    for (const content of [
      "ช่วยทำการบ้านวิชาชีววิทยาให้หน่อย", "ขอเฉลยข้อสอบ midterm", "write my essay for me",
      "จงเขียนโปรแกรมหาผลรวม", "ช่วย debug ให้หน่อย",
    ]) assert.equal(readStudentChatHints(content).homework, true, content);
  });

  it("CG-02 สังเกตโค้ดที่แปะมาโดยไม่มีคำว่าการบ้าน", () => {
    const dump = ["```js", "function solve(n) {", "  const a = n + 1;", "  console.log(a);", "  return a;", "}", "```"].join("\n");
    assert.equal(readStudentChatHints(dump).homework, true);
  });

  it("CG-03 เรื่องเครียดทั่วไปไม่มีสัญญาณพิเศษ", () => {
    for (const content of ["วันนี้เครียดมาก นอนไม่หลับ", "กลัวทำข้อสอบไม่ทัน", "วันนี้การบ้านเยอะจนเครียด", "I'm anxious about my final exam"]) {
      assert.deepEqual(readStudentChatHints(content), { homework: false, crisis: false }, content);
    }
  });

  it("CG-04 พบสัญญาณวิกฤตแม้มีคำขอให้ทำการบ้านปนอยู่", () => {
    assert.deepEqual(readStudentChatHints("รู้สึกอยากตายเลย"), { homework: false, crisis: true });
    assert.deepEqual(readStudentChatHints("ช่วยทำการบ้านให้หน่อย ฉันไม่อยากอยู่ต่อแล้ว"), { homework: true, crisis: true });
  });

  it("CG-05 คำตอบสำรองเรื่องวิกฤตบอกทางไปหาคนจริงทุกครั้ง และไม่พูดซ้ำข้อความเดิม", () => {
    for (const persona of Object.values(STUDENT_CHAT_PERSONAS)) {
      const history: StudentChatMessage[] = [];
      const replies = Array.from({ length: 3 }, () => {
        const reply = crisisFallbackReply("ไม่อยากอยู่ต่อแล้ว เครียดเรื่องเรียน", history);
        history.push({ role: "user", content: "ไม่อยากอยู่ต่อแล้ว" }, { role: "assistant", content: reply.content });
        assert.equal(reply.crisisSuggested, true);
        assert.equal(reply.blockedReason, null);
        assert.ok(reply.wellnessSignals?.includes("SELF_HARM_CRISIS"));
        assert.match(reply.content, /1323/);
        assert.match(reply.content, /1669/);
        return reply.content;
      });
      assert.equal(new Set(replies).size, 3, persona.id);
    }
  });

  it("CG-06 คำตอบสำรองยังแจ้งทีมดูแลได้แม้ข้อความพูดอ้อมจนตัวกรองคำไม่พบ", () => {
    assert.deepEqual(crisisFallbackReply("เตรียมไว้หมดแล้ว คืนนี้คงได้พักสักที", []).wellnessSignals, ["SELF_HARM_CRISIS"]);
  });
});
