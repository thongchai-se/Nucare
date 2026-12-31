import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatMhCareNotePayload,
  presentClinicalNote,
} from "./clinical-note-display";

describe("clinical-note-display", () => {
  it("แปลง S/O/A/P เป็นหัวข้อไทย และเก็บใหม่เป็นไทย", () => {
    assert.equal(
      presentClinicalNote("S: เครียดสอบ\nO: สีหน้ากังวล\nA: ความเครียดปานกลาง"),
      "นักศึกษาเล่า: เครียดสอบ\nสิ่งที่สังเกต: สีหน้ากังวล\nประเมิน: ความเครียดปานกลาง"
    );
    assert.equal(presentClinicalNote("P: นัดติดตาม"), "แผนการดูแล: นัดติดตาม");
    assert.equal(presentClinicalNote("นิสิตเล่า: เครียดสอบ"), "นักศึกษาเล่า: เครียดสอบ");

    const mh = formatMhCareNotePayload({
      subjective: "กังวลฝึกงาน",
      objective: "พูดช้า",
      assessment: "เครียดปานกลาง",
      plan: "นัดสัปดาห์หน้า",
    });
    assert.match(mh.summary, /นักศึกษาเล่า:/);
    assert.match(mh.interventionPlan, /^แผนการดูแล:/);
  });
});
