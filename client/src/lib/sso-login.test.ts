import assert from "node:assert/strict";
import { it } from "node:test";
import { getSsoErrorMessage, rememberSsoNextPath, takeSsoNextPath } from "./sso-login";

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage;
};

it("SL-01 แสดงข้อความเฉพาะรหัสที่รู้จัก", () => {
  assert.match(getSsoErrorMessage("failed"), /ผู้ดูแลระบบ/);
  for (const status of [null, "done", "<b>x</b>", "constructor"]) assert.equal(getSsoErrorMessage(status), "");
});

it("SL-02 จำปลายทางภายในระบบและใช้ได้ครั้งเดียว", () => {
  const storage = createStorage();
  rememberSsoNextPath("/student/advisor", storage);
  assert.equal(takeSsoNextPath(storage), "/student/advisor");
  assert.equal(takeSsoNextPath(storage), null);
  rememberSsoNextPath("https://example.test/student", storage);
  assert.equal(takeSsoNextPath(storage), null);
});
