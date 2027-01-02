// ยิงผ่านเว็บ (Next.js) เหมือนเบราว์เซอร์จริง ทุกคนใช้ IP เดียวกันแบบเครือข่ายมหาวิทยาลัย

const [upstream] = process.argv.slice(2);
const USERS = Number(process.env.LOAD_USERS || 300);
const LIMIT_MS = 3000;
const MIX_SECONDS = Number(process.env.LOAD_MIX_SECONDS || 45);
/** รหัสตามรูปแบบของระบบ รหัสนักศึกษาตรงกับที่ load-test-seed.cjs สร้าง */
const passwordOf = (id) => id.startsWith("student") ? `Nu69900${id.slice(7)}0` : `Nu${id}@load.test`;
const pad = (value) => String(value).padStart(4, "0");
const range = (length) => Array.from({ length }, (_, index) => index);
const results = new Map();

async function call(step, path, cookie = "", body) {
  const started = performance.now();
  let status = 0;
  let response;
  let text = "";
  try {
    response = await fetch(`http://${upstream}${path}`, {
      method: body ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(60_000),
      headers: { Cookie: cookie, Origin: "https://nucare.example.test", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    text = await response.text();
    status = response.status;
  } catch (error) {
    status = error.cause?.code ?? error.name;
  }
  const row = results.get(step) ?? { times: [], bad: {} };
  row.times.push(performance.now() - started);
  if (!(status >= 200 && status < 300)) row.bad[status] = (row.bad[status] ?? 0) + 1;
  results.set(step, row);
  return { ok: response?.ok, response, json: () => JSON.parse(text) };
}

const login = async (id, step) => {
  const { ok, response } = await call(step, "/api/auth/login", "", { identifier: `${id}@load.test`, password: passwordOf(id) });
  return ok ? response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") : null;
};

const staff = await login("staff0000", "เตรียม");
const { surveys } = (await call("เตรียม", "/api/student-development/surveys", staff)).json();
const opened = await call("เปิดรอบให้ 1,000 คน", `/api/student-development/surveys/${surveys[0].id}/waves`, staff, { label: "Load", openNow: true });
if (!opened.ok) throw new Error("เปิดรอบแบบประเมินไม่สำเร็จ");

// ช่วงที่ 1: ทุกคนกดขั้นเดียวกันพร้อมกันในวินาทีเดียว
const students = range(USERS).map((i) => ({ id: `student${pad(i)}` }));
await Promise.all(students.map(async (s) => { s.cookie = await login(s.id, "เข้าระบบพร้อมกัน"); }));
const ready = students.filter(({ cookie }) => cookie);
await Promise.all(ready.map((s) => call("เปิดหน้าเว็บพร้อมกัน", "/student", s.cookie)));
await Promise.all(ready.map((s) => call("แดชบอร์ดพร้อมกัน", "/api/student/dashboard", s.cookie)));
await Promise.all(ready.map(async (s) => {
  const started = await call("เปิดแบบประเมินพร้อมกัน", "/api/student/surveys/start", s.cookie);
  if (started.ok) s.start = started.json();
}));
await Promise.all(ready.filter(({ start }) => start).map((s, index) => {
  const survey = s.start.survey ?? s.start.surveys?.[0];
  const answers = survey.questions.flatMap((question) => question.options?.length
    ? [{ questionId: question.id, value: question.options[index % 2].value }] : []);
  return call("ส่งแบบประเมินพร้อมกัน", `/api/student/surveys/${survey.id}/responses`, s.cookie, { waveId: survey.waveId ?? survey.activeWave?.id ?? survey.wave?.id, answers });
}));

// ช่วงที่ 2: ใช้งานปนกันต่อเนื่อง คนเดิม 300 คน เปิดหน้าใหม่ทุก 5-15 วินาที
const staffIds = [...range(8).map((i) => `teacher${pad(i + 6)}`), "teacher0000", "staff0001", "executive0000"];
const people = [
  ...ready.slice(0, USERS - staffIds.length).map(({ cookie }) => ({ cookie, step: "นักศึกษาใช้งานปกติ", pages: [
    ["/student", "/api/auth/session", "/api/site-settings/public", "/api/student/dashboard", "/api/student/surveys/active?home=1", "/api/alerts/me"],
    ["/api/student/consultation-teachers", "/api/student/consultation-requests"],
  ] })),
  ...await Promise.all(staffIds.map(async (id) => ({ cookie: await login(id, "เตรียม"), step: "บุคลากรใช้งานปกติ", pages: [
    id.startsWith("teacher0000") ? ["/api/mental-health/dashboard", "/api/alerts/me"]
      : id.startsWith("teacher") ? ["/advisor", "/api/advisor/students", "/api/advisor/referrals", "/api/advisor/consultation-requests", "/api/alerts/me"]
      : id.startsWith("staff") ? ["/api/student-development/dashboard", "/api/student-development/care-overview"]
      : ["/api/executive/dashboard", "/api/executive/home-summary"],
  ] }))),
];
const end = Date.now() + MIX_SECONDS * 1000;
const mixStarted = Date.now();
await Promise.all(people.map(async ({ cookie, step, pages }, index) => {
  await new Promise((done) => setTimeout(done, (index / people.length) * 10_000));
  for (let turn = 0; Date.now() < end; turn += 1) {
    await Promise.all(pages[turn % pages.length].map((path) => call(step, path, cookie)));
    await new Promise((done) => setTimeout(done, 5000 + Math.random() * 10_000));
  }
}));
const mixSeconds = (Date.now() - mixStarted) / 1000;

let failed = false;
for (const [step, { times, bad }] of results) {
  if (step === "เตรียม") continue;
  times.sort((a, b) => a - b);
  const at = (ratio) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * ratio))]);
  const ok = !Object.keys(bad).length && (step.startsWith("เปิดรอบ") || at(0.95) <= LIMIT_MS);
  failed ||= !ok;
  console.log(`${ok ? "PASS" : "FAIL"} ${step}: ${times.length} ครั้ง, กลาง ${at(0.5)} ms, p95 ${at(0.95)} ms, ช้าสุด ${at(1)} ms${ok ? "" : `, ผิดพลาด ${JSON.stringify(bad)}`}`);
}
const mixed = ["นักศึกษาใช้งานปกติ", "บุคลากรใช้งานปกติ"].reduce((sum, step) => sum + (results.get(step)?.times.length ?? 0), 0);
console.log(`ใช้งานปนกัน ${mixed} คำขอใน ${Math.round(mixSeconds)} วินาที`);
process.exitCode = failed ? 1 : 0;
