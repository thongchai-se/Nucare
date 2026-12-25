import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractPairStep,
  extractStaffStep,
  extractStudentStep,
  parseCsvText,
  parsePhone,
  parseStudyYear,
} from "./parse-roster";

const advisorSheet = {
  name: "อาจารย์ที่ปรึกษา",
  rows: [
    ["คำนำหน้า/ตำแหน่ง", "ชื่อ-นามสกุล *", "อีเมล *"],
    ["ผศ.ดร.", "สมใจ ตัวอย่าง", "somjai@uni.ac.th"],
    [null, null, null],
    ["อ.", "มานะ ทดสอบ", "mana@uni.ac.th"],
  ],
};

const studentSheet = {
  name: "นักศึกษาในความดูแล",
  rows: [
    [
      "รหัสนักศึกษา *",
      "ชื่อ-นามสกุล *",
      "ชั้นปี *",
      "กลุ่ม/เซค *",
      "อีเมล",
      "เบอร์โทรศัพท์",
      "เบอร์ผู้ปกครอง",
      "อีเมลอาจารย์ที่ปรึกษา *",
    ],
    [
      "690000001-1",
      "นางสาวใจดี ตัวอย่าง",
      1,
      "1",
      "",
      812345678,
      "",
      "somjai@uni.ac.th",
    ],
    [
      6930601275,
      "นายมีสุข ทดลอง",
      "2",
      "A",
      "meesuk@mail.com",
      "081-234-5678",
      null,
      "mana@uni.ac.th",
    ],
  ],
};

describe("cell helpers", () => {
  it("อ่านชั้นปีและเบอร์โทรจากค่าหลายแบบ", () => {
    assert.equal(parseStudyYear("ปี 3"), 3);
    assert.equal(parseStudyYear(2), 2);
    assert.equal(parseStudyYear(""), 0);
    assert.equal(parsePhone(898765432), "0898765432");
    assert.equal(parsePhone("098-2743059"), "098-2743059");
  });
});

const instructionSheet = {
  name: "วิธีกรอก",
  rows: [
    ["รหัสนักศึกษา", "ชื่อ-นามสกุล", "ชั้นปี", "กลุ่ม/เซค", "อีเมลอาจารย์ที่ปรึกษา"],
    ["000000000-0", "ตัวอย่าง", 1, 1, "x@y.z"],
  ],
};

describe("extractStaffStep (ขั้นที่ 1)", () => {
  it("อ่านชีตอาจารย์จากแบบฟอร์มรวม ข้ามชีตนักศึกษาและวิธีกรอก", () => {
    const result = extractStaffStep([
      instructionSheet,
      studentSheet,
      { ...advisorSheet, name: "Sheet9" },
    ]);
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.sheets, ["Sheet9"]);
    assert.equal(result.defaultedAdvisor, true);
    assert.deepEqual(
      result.staff.map((person) => [person.name, person.email, person.roles]),
      [
        ["ผศ.ดร.สมใจ ตัวอย่าง", "somjai@uni.ac.th", ["ADVISOR"]],
        ["อ.มานะ ทดสอบ", "mana@uni.ac.th", ["ADVISOR"]],
      ],
    );
  });

  it("อ่านบทบาทหลายค่าจากไฟล์บุคลากร และแจ้งบทบาทที่ไม่รู้จัก", () => {
    const result = extractStaffStep([
      {
        name: "staff.csv",
        rows: parseCsvText(
          'title,name,email,role\n,สมใจ,somjai@uni.ac.th,"อาจารย์ที่ปรึกษา, ผู้บริหาร"\n,ผิด,x@uni.ac.th,พนักงาน\n,ว่าง,blank@uni.ac.th,\n',
        ),
      },
    ]);
    assert.equal(result.defaultedAdvisor, false);
    assert.deepEqual(result.staff[0].roles, ["EXECUTIVE", "ADVISOR"]);
    assert.deepEqual(result.staff[1].roles, []);
    assert.equal(result.staff[1].rolesRaw, "พนักงาน");
    assert.deepEqual(result.staff[2].roles, ["ADVISOR"]);
  });

  it("ดึงอาจารย์จากไฟล์ตารางเดียวโดยไม่นับอีเมลซ้ำ", () => {
    const result = extractStaffStep([
      {
        name: "flat",
        rows: [
          [
            "รหัสนักศึกษา",
            "ชื่อ-นามสกุล",
            "ชั้นปี",
            "กลุ่ม/เซค",
            "คำนำหน้าอาจารย์",
            "ชื่ออาจารย์ที่ปรึกษา",
            "อีเมลอาจารย์ที่ปรึกษา",
          ],
          ["690000001-1", "ก", 1, 1, "อ.", "สมใจ", "Somjai@uni.ac.th"],
          ["693060127-5", "ข", 1, 1, "อ.", "สมใจ", "somjai@uni.ac.th"],
        ],
      },
    ]);
    assert.equal(result.staff.length, 1);
    assert.equal(result.staff[0].email, "somjai@uni.ac.th");
  });

  it("แจ้งเมื่อไม่พบอาจารย์", () => {
    assert.equal(extractStaffStep([studentSheet]).issues.length, 1);
  });
});

describe("extractStudentStep (ขั้นที่ 2)", () => {
  it("อ่านนักศึกษาจากทุกชีต เก็บเลขแถว และเติม 0 หน้าเบอร์", () => {
    const result = extractStudentStep([
      instructionSheet,
      advisorSheet,
      studentSheet,
      {
        name: "ปี2",
        rows: [
          ["รายชื่อปี 2"],
          [],
          ["รหัสนักศึกษา", "ชื่อ-นามสกุล", "ชั้นปี", "เซค"],
          ["683060126-1", "ค", 2, "1"],
        ],
      },
    ]);
    assert.deepEqual(result.issues, []);
    assert.equal(result.students.length, 3);
    assert.equal(result.students[0].phone, "0812345678");
    assert.equal(result.students[1].sourceRow, 3);
    assert.deepEqual(result.students[2].source, { sheet: "ปี2", row: 4 });
  });

  it("รับไฟล์ที่ยังใช้หัวคอลัมน์ รหัสนิสิต", () => {
    const result = extractStudentStep([
      { name: "s", rows: [["รหัสนิสิต", "ชื่อนิสิต", "ชั้นปี", "กลุ่ม"], ["691100011-1", "ก", "1", "A"]] },
    ]);
    assert.equal(result.students.length, 1);
  });

  it("แจ้งคอลัมน์ที่ขาด", () => {
    const result = extractStudentStep([
      {
        name: "s",
        rows: [
          ["รหัสนักศึกษา", "ชั้นปี"],
          ["1", "1"],
        ],
      },
    ]);
    assert.match(result.issues[0], /ชื่อ-นามสกุล/);
  });
});

describe("ชีตเดียวที่มีรายชื่อกับอีเมลอาจารย์ แต่ไม่มีชั้นปีและกลุ่ม", () => {
  const single = {
    name: "รายชื่อ",
    rows: [["รหัสนักศึกษา", "ชื่อ", "นามสกุล", "อีเมลอาจารย์ที่ปรึกษา"], ["690000001-1", "ใจดี", "ตัวอย่าง", "somjai@uni.ac.th"]],
  };

  it("ใช้เป็นรายชื่อนักศึกษาได้ เมื่อไฟล์ไม่มีชีตรายชื่ออื่น", () => {
    const step = extractStudentStep([advisorSheet, single]);
    assert.deepEqual(step.issues, []);
    assert.deepEqual(step.students.map(({ studentId, name, studyYear, section }) => [studentId, name, studyYear, section]), [
      ["690000001-1", "ใจดี ตัวอย่าง", null, ""],
    ]);
  });

  it("เป็นชีตจับคู่เหมือนเดิม เมื่อไฟล์มีชีตรายชื่อแล้ว", () => {
    const step = extractStudentStep([studentSheet, single]);
    assert.deepEqual(step.sheets, [studentSheet.name]);
  });

  it("บอกคอลัมน์ที่ขาดเมื่อไฟล์มีแต่รหัสกับอีเมลอาจารย์", () => {
    const step = extractStudentStep([{ name: "จับคู่", rows: [["รหัสนักศึกษา", "อีเมลอาจารย์ที่ปรึกษา"], ["690000001-1", "somjai@uni.ac.th"]] }]);
    assert.deepEqual(step.issues, ['ชีต "จับคู่" ขาดคอลัมน์: ชื่อ-นามสกุล']);
  });

  it("ไฟล์ที่ไม่มีนักศึกษาเลย บอกเฉพาะคอลัมน์ที่จำเป็น", () => {
    assert.deepEqual(extractStudentStep([advisorSheet]).issues, ["ไม่พบรายชื่อนักศึกษา ต้องมีคอลัมน์ รหัสนักศึกษา และ ชื่อ-นามสกุล"]);
  });
});

describe("extractPairStep (ขั้นที่ 3)", () => {
  it("อ่านจากไฟล์นักศึกษาที่มีอีเมลอาจารย์ หรือไฟล์จับคู่ 2 คอลัมน์", () => {
    const fromRoster = extractPairStep([
      instructionSheet,
      advisorSheet,
      studentSheet,
    ]);
    assert.deepEqual(
      fromRoster.pairs.map((pair) => [
        pair.studentId,
        pair.advisorEmail,
        pair.source.row,
      ]),
      [
        ["690000001-1", "somjai@uni.ac.th", 2],
        ["6930601275", "mana@uni.ac.th", 3],
      ],
    );
    const fromPairs = extractPairStep([
      {
        name: "pairs.csv",
        rows: parseCsvText(
          "รหัสนักศึกษา,อีเมลอาจารย์ที่ปรึกษา\n690000001-1,A@uni.ac.th\n",
        ),
      },
    ]);
    assert.equal(fromPairs.pairs[0].advisorEmail, "a@uni.ac.th");
  });

  it("แจ้งเมื่อไม่มีคอลัมน์อีเมลอาจารย์", () => {
    assert.equal(extractPairStep([advisorSheet]).issues.length, 1);
  });
});

describe("ชื่อกับนามสกุลแยกคอลัมน์", () => {
  const sheet = (rows: string[][]) => [{ name: "ทะเบียน", rows }];

  it("รวมคำนำหน้า ชื่อ และนามสกุล โดยเลขแถวยังตรงกับไฟล์", () => {
    const step = extractStudentStep(sheet([
      ["รายชื่อนักศึกษา"],
      ["รหัสนักศึกษา", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชั้นปี", "กลุ่ม"],
      ["690000001-1", "นางสาว", "ใจดี", "ตัวอย่าง", "1", "2"],
      ["693060127-5", "", "มานะ", "ทดสอบ", "1", "2"],
    ]));
    assert.deepEqual(step.issues, []);
    assert.deepEqual(step.students.map(({ name, source }) => [name, source.row]), [["นางสาวใจดี ตัวอย่าง", 3], ["มานะ ทดสอบ", 4]]);
  });

  it("ไม่เติมคำนำหน้าซ้ำ และเก็บคำนำหน้าที่แยกจากชื่อเต็ม", () => {
    const [first] = extractStudentStep(sheet([
      ["รหัสนักศึกษา", "คำนำหน้าชื่อ", "ชื่อ", "สกุล", "ชั้นปี", "กลุ่ม"],
      ["690000001-1", "นาย", "นายมานะ", "ทดสอบ", "1", "2"],
    ])).students;
    assert.equal(first.name, "นายมานะ ทดสอบ");
    const [full] = extractStudentStep(sheet([
      ["รหัสนักศึกษา", "คำนำหน้า", "ชื่อ-นามสกุล", "ชั้นปี", "กลุ่ม"],
      ["690000001-1", "นาย", "มานะ ทดสอบ", "1", "2"],
    ])).students;
    assert.equal(full.name, "นายมานะ ทดสอบ");
  });

  it("บุคลากรใช้ได้เหมือนกันโดยคำนำหน้าไม่ซ้ำ", () => {
    const step = extractStaffStep(sheet([
      ["คำนำหน้า", "ชื่อ", "นามสกุล", "อีเมล"],
      ["ผศ.ดร.", "สมใจ", "ตัวอย่าง", "somjai@uni.ac.th"],
    ]));
    assert.equal(step.staff[0].name, "ผศ.ดร.สมใจ ตัวอย่าง");
  });

  it("ยังแจ้งขาดคอลัมน์เมื่อมีแต่ชื่อไม่มีนามสกุล", () => {
    const step = extractStudentStep(sheet([["รหัสนักศึกษา", "ชื่อ", "ชั้นปี", "กลุ่ม"], ["690000001-1", "ใจดี", "1", "2"]]));
    assert.equal(step.students.length, 0);
    assert.match(step.issues[0], /ชื่อ-นามสกุล/);
  });
});
