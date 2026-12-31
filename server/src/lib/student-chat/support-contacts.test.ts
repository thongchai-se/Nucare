import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectChatSupportContacts } from "./support-contacts";

const person = (id: string) => ({ id, name: `ชื่อ ${id}`, image: null });
const phones = (values: Record<string, string>) => async ({ id }: { id: string }) => values[id] ?? null;

describe("เบอร์คนจริงในแชท AI", () => {
  it("แสดงที่ปรึกษาทุกคนที่มีเบอร์ และผู้เชี่ยวชาญตามที่สุ่มได้", async () => {
    const read = phones({ a1: "0810000001", s1: "0820000001", s2: "0820000002" });
    for (const [index, id] of ["s1", "s2"].entries()) {
      const result = await selectChatSupportContacts([person("a1"), person("a2")], [person("s1"), person("s2")], read, () => index);
      assert.deepEqual(result.advisors, [{ name: "ชื่อ a1", phone: "0810000001" }]);
      assert.equal(result.specialist?.name, `ชื่อ ${id}`);
    }
  });

  it("สุ่มใหม่เมื่อคนที่ได้ไม่มีเบอร์ และอ่านเบอร์แต่ละคนครั้งเดียว", async () => {
    const reads: string[] = [];
    const result = await selectChatSupportContacts([], [person("s1"), person("s2"), person("s3")], async ({ id }) => {
      reads.push(id);
      return id === "s2" ? "0820000002" : null;
    }, () => 0);
    assert.deepEqual(result, { advisors: [], specialist: { name: "ชื่อ s2", phone: "0820000002" } });
    assert.equal(new Set(reads).size, reads.length);
  });

  it("ไม่แสดงคนเดิมซ้ำเมื่อที่ปรึกษาเป็นผู้เชี่ยวชาญด้วย และคืนค่าว่างเมื่อไม่มีใครมีเบอร์", async () => {
    const both = person("x");
    assert.deepEqual(await selectChatSupportContacts([both], [both], phones({ x: "0810000009" })), {
      advisors: [{ name: "ชื่อ x", phone: "0810000009" }], specialist: null,
    });
    assert.deepEqual(await selectChatSupportContacts([person("a")], [person("s")], phones({})), { advisors: [], specialist: null });
  });
});
