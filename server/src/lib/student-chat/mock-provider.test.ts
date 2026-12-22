import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMockChatProvider } from "./mock-provider";

describe("mock student chat provider", () => {
  const provider = createMockChatProvider();

  it("MP-01 refuses homework in peer tone", async () => {
    const reply = await provider.reply({
      personaId: "peer-male",
      content: "ช่วยเขียนโค้ดการบ้านให้หน่อย",
      history: [],
    });
    assert.equal(reply.blockedReason, "homework");
    assert.match(reply.content, /โจทย์|โค้ด|ติวเตอร์|การบ้าน|ข้อสอบ/);
  });

  it("MP-02 replies supportively for stress talk", async () => {
    const reply = await provider.reply({
      personaId: "peer-female",
      content: "เครียดมากเลยช่วงนี้",
      history: [],
    });
    assert.equal(reply.blockedReason, null);
    assert.ok(reply.content.length > 10);
    assert.match(reply.content, /ฟัง|เครียด|หนัก|เล่า/i);
  });

  it("MP-03 ใช้ข้อความช่วยเหลือด่วนแม้มีคำขอให้ทำการบ้านปนอยู่", async () => {
    const reply = await provider.reply({
      personaId: "peer-male",
      content: "ช่วยทำการบ้านให้หน่อย ฉันไม่อยากอยู่ต่อแล้ว",
      history: [],
    });
    assert.equal(reply.crisisSuggested, true);
    assert.equal(reply.blockedReason, null);
    assert.match(reply.content, /1323/);
    const next = await provider.reply({
      personaId: "peer-male",
      content: "ไม่อยากอยู่ต่อแล้วจริง ๆ",
      history: [{ role: "assistant", content: reply.content }],
    });
    assert.equal(next.crisisSuggested, true);
    assert.notEqual(next.content, reply.content);
  });

  it("ตอบต่างกันเมื่อผู้ใช้ขอระบายหรือช่วยคิดก้าวถัดไป", async () => {
    const input = { personaId: "peer-female", content: "เครียดเรื่องสอบ", history: [] } as const;
    const listening = await provider.reply({ ...input, history: [], intent: "listen" });
    const planning = await provider.reply({ ...input, history: [], intent: "plan" });
    assert.match(listening.content, /ฟัง/);
    assert.match(planning.content, /ทำได้ในวันนี้/);
  });

  it("ปรับตามคำขอในข้อความเมื่อไม่ส่งโหมด และให้คำขอล่าสุดมาก่อนโหมดเก่า", async () => {
    const input = { personaId: "peer-male", history: [] } as const;
    const planning = await provider.reply({ ...input, history: [], content: "งานเยอะไปหมด ช่วยคิดหน่อยว่าควรเริ่มจากไหน" });
    const listening = await provider.reply({ ...input, history: [], intent: "plan", content: "ขอแค่เล่าก่อน ยังไม่ต้องแนะนำ" });
    assert.match(planning.content, /ทำได้ในวันนี้/);
    assert.match(listening.content, /ฟังอยู่/);
    assert.doesNotMatch(listening.content, /ทำได้ในวันนี้/);
  });
});
