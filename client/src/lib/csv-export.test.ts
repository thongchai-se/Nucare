import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadCsv, escapeCsvCell, pushRetainedAnswerRows, rowsToCsv } from "./csv-export";
import { formatOfficialRecordCode } from "./official-ref";

test("quotes separators and escapes embedded quotes without changing content", () => {
  assert.equal(rowsToCsv([["a,b", 'x"y'], ["two\nlines", -3]]), '"a,b","x""y"\r\n"two\nlines","-3"');
});

test("exports retained answers with response links and preserves multiline labels safely", () => {
  const rows: unknown[][] = [];
  const responseId = "cmx7gotcg002sayn4lsez3akg";
  pushRetainedAnswerRows(rows, [
    { responseId, questionId: "q1", order: 1, prompt: "ตัวเลือก", value: ["ข้อ ก", 'ข้อ "ข"'] },
    { responseId, questionId: "q2", order: 2, prompt: "ข้อเสนอแนะ", value: "=บรรทัดแรก\nบรรทัดหลัง" },
  ]);
  const responseRef = formatOfficialRecordCode({ id: responseId, entityType: "SurveyResponse" });
  assert.deepEqual(rows.slice(2).map((row) => row[0]), [responseRef, responseRef]);
  assert.match(String(rows[2][1]), /^SUR-[2-9A-Z]{6}$/);
  const csv = rowsToCsv(rows);
  assert.ok(!csv.includes(responseId));
  assert.ok(csv.includes('"ข้อ ก\nข้อ ""ข"""'));
  assert.ok(csv.endsWith('"\'=บรรทัดแรก\nบรรทัดหลัง"'));
});

test("keeps strings starting with spreadsheet formula markers as text", () => {
  for (const text of ["=1+1", " +5", "-code", "@example", "\ttext", "\rtext", "＝1+1"]) {
    assert.equal(escapeCsvCell(text), `"'${text}"`);
  }
  assert.equal(escapeCsvCell("student@test.invalid"), '"student@test.invalid"');
  assert.equal(escapeCsvCell("000123"), '"000123"');
});

test("keeps the file URL available when the browser starts downloading and cleans up after a failed click", (context) => {
  const url = "blob:csv-test";
  let shouldFail = false;
  const anchor = {
    href: "",
    download: "",
    hidden: false,
    click: () => {
      if (shouldFail) throw new Error("click failed");
    },
    remove: context.mock.fn(),
  };
  const append = context.mock.fn();
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => anchor, body: { append } },
  });
  context.after(() => { Reflect.deleteProperty(globalThis, "document"); });

  const revoke = context.mock.method(URL, "revokeObjectURL", () => {});
  context.mock.method(URL, "createObjectURL", () => url);
  context.mock.timers.enable({ apis: ["setTimeout"] });

  downloadCsv("report", [["ชื่อ"]]);
  assert.equal(anchor.download, "report.csv");
  assert.equal(anchor.href, url);
  assert.equal(anchor.hidden, true);
  assert.deepEqual(append.mock.calls[0].arguments, [anchor]);
  assert.equal(anchor.remove.mock.callCount(), 1);
  assert.equal(revoke.mock.callCount(), 0);

  shouldFail = true;
  assert.throws(() => downloadCsv("report.csv", []), /click failed/);
  assert.equal(anchor.download, "report.csv");
  assert.equal(anchor.remove.mock.callCount(), 2);
  assert.equal(revoke.mock.callCount(), 0);

  context.mock.timers.runAll();
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [[url], [url]]);
});
