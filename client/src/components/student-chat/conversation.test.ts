import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextTurn, splitBubbles, typingDelay } from "./conversation";
import type { StudentChatMessage } from "./types";

const said = (id: string, content: string, delivery?: StudentChatMessage["delivery"]): StudentChatMessage => ({ id, role: "user", content, delivery });
const answered = (id: string, content: string): StudentChatMessage => ({ id, role: "assistant", content });

describe("รอบการตอบของแชท AI", () => {
  it("รวมข้อความที่เล่าติดกันเป็นรอบเดียว ไม่ตอบแทรกทีละประโยค", () => {
    const turn = nextTurn([answered("g", "วันนี้เป็นไงบ้าง"), said("1", "วันนี้ขึ้นวอร์ด", "waiting"), said("2", "โดนดุด้วย", "waiting")]);
    assert.deepEqual(turn, {
      ids: ["1", "2"], content: "วันนี้ขึ้นวอร์ด\nโดนดุด้วย", history: [{ role: "assistant", content: "วันนี้เป็นไงบ้าง" }],
    });
  });

  it("ข้อความที่ส่งระหว่างรอคำตอบไม่หาย และรอบถัดไปเห็นคำตอบก่อนหน้าแล้ว", () => {
    const turn = nextTurn([said("1", "โดนดุ"), said("2", "ต่อหน้าคนไข้", "waiting"), answered("a", "ใครดุเหรอ")]);
    assert.deepEqual(turn?.ids, ["2"]);
    assert.deepEqual(turn?.history, [{ role: "user", content: "โดนดุ" }, { role: "assistant", content: "ใครดุเหรอ" }]);
  });

  it("ข้อความที่กำลังรอคำตอบอยู่ไม่ถูกส่งซ้ำ และยังไม่นับเป็นบริบท", () => {
    assert.deepEqual(nextTurn([answered("g", "ว่าไง"), said("1", "โดนดุ", "sending"), said("2", "อยากกลับบ้าน", "waiting")]), {
      ids: ["2"], content: "อยากกลับบ้าน", history: [{ role: "assistant", content: "ว่าไง" }],
    });
  });

  it("ไม่มีอะไรค้างก็ไม่ต้องขอคำตอบ และข้อความที่ส่งไม่ถึงรอให้กดส่งใหม่", () => {
    assert.equal(nextTurn([answered("g", "ว่าไง"), said("1", "ดี")]), null);
    assert.equal(nextTurn([said("1", "ฮัลโหล", "failed")]), null);
  });

  it("แต่ละรอบไม่ยาวเกินที่เซิร์ฟเวอร์รับ ส่วนที่เหลือรอรอบถัดไป", () => {
    const long = "ก".repeat(1500);
    assert.deepEqual(nextTurn([said("1", long, "waiting"), said("2", long, "waiting")])?.ids, ["1"]);
    assert.equal(nextTurn([said("1", "ก".repeat(2000), "waiting")])?.content.length, 2000);
  });

  it("ส่งบริบทให้ AI จำเรื่องได้ถึง 40 ข้อความล่าสุด", () => {
    const messages = Array.from({ length: 50 }, (_, index) => (index % 2 ? answered : said)(String(index), `ข้อความ ${index}`));
    const history = nextTurn([...messages, said("n", "ต่อ", "waiting")])?.history;
    assert.equal(history?.length, 40);
    assert.equal(history?.at(-1)?.content, "ข้อความ 49");
  });
});

describe("ข้อความตอบของแชท AI", () => {
  it("แบ่งเป็นข้อความสั้นทีละข้อความ และไม่แตกเป็นข้อความย่อยจำนวนมาก", () => {
    assert.deepEqual(splitBubbles("ต่อหน้าคนไข้เลยเหรอ\n\n แล้วเขาว่าไงต่อ "), ["ต่อหน้าคนไข้เลยเหรอ", "แล้วเขาว่าไงต่อ"]);
    assert.deepEqual(splitBubbles("1\n2\n3\n4\n5\n6"), ["1", "2", "3", "4\n5\n6"]);
  });

  it("เว้นจังหวะพิมพ์ตามความยาว แต่ไม่ให้รอนาน", () => {
    assert.ok(typingDelay("สั้น") < typingDelay("ข้อความที่ยาวกว่านี้พอสมควร"));
    assert.ok(typingDelay("ก".repeat(500)) <= 2000);
  });
});
