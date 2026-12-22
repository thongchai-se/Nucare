import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listStudentChatPersonasPublic, pickStudentChatGreeting, STUDENT_CHAT_PERSONAS } from "./personas";

const at = (bangkokTime: string) => new Date(`2026-12-23T${bangkokTime}:00+07:00`);

describe("student chat personas", () => {
  it("ทักไม่ซ้ำประโยคเดิมทุกครั้งที่เข้าห้อง", () => {
    for (const persona of Object.values(STUDENT_CHAT_PERSONAS)) {
      const greetings = new Set(Array.from({ length: 20 }, (_, index) => pickStudentChatGreeting(persona, at("13:00"), () => index / 20)));
      assert.ok(greetings.size >= 3, persona.id);
      for (const greeting of greetings) assert.match(greeting, new RegExp(persona.displayName));
    }
  });

  it("ทักตามเวลาไทย ไม่ใช่เวลาของเซิร์ฟเวอร์", () => {
    for (const persona of Object.values(STUDENT_CHAT_PERSONAS)) {
      const all = (time: string) => new Set(Array.from({ length: 50 }, (_, index) => pickStudentChatGreeting(persona, at(time), () => index / 50)));
      assert.ok([...all("01:30")].some((greeting) => /ยังไม่นอน/.test(greeting)), persona.id);
      assert.ok([...all("23:00")].some((greeting) => /ยังไม่นอน/.test(greeting)), persona.id);
      for (const time of ["08:00", "13:00", "18:00"]) {
        assert.ok(![...all(time)].some((greeting) => /ยังไม่นอน/.test(greeting)), `${persona.id} ${time}`);
      }
      assert.ok(![...all("18:00")].some((greeting) => /เช้า/.test(greeting)), persona.id);
    }
  });

  it("ส่งคำทักให้หน้าเว็บโดยไม่เปิดเผยคำสั่งของตัวละคร", () => {
    for (const persona of listStudentChatPersonasPublic(at("13:00"))) {
      assert.deepEqual(Object.keys(persona).sort(), ["displayName", "gender", "greeting", "id", "shortBio"]);
      assert.ok(persona.greeting.length > 0);
    }
  });
});
