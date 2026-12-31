#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
# Compose ให้ environment ของ shell มีลำดับสูงกว่า env-file จึงกันค่าจากระบบจริงออกก่อน
while IFS= read -r name; do
  unset "$name"
done < <(compgen -e NUCARE_)
unset FIELD_ENCRYPTION_KEYS_FILE
fixture="$(mktemp -d ./.env.faculty.ci-XXXXXX)"
project="nucare-ci-$(openssl rand -hex 6)"
export NUCARE_RESOURCE_PREFIX="$project"
env_file="$fixture/compose.env"
compose=(docker compose -p "$project" --env-file "$env_file" -f docker-compose.faculty.yml)

cleanup() {
  local result=$?
  if [[ -f "$env_file" ]]; then
    if [[ "$result" -ne 0 ]]; then
      "${compose[@]}" ps -a || true
      "${compose[@]}" logs --tail=60 || true
    fi
    "${compose[@]}" down --volumes --timeout 10 || result=1
  fi
  rm -f -- "$fixture"/{postgres,database,access,refresh,admin,fields,backup}.txt "$env_file"
  rmdir -- "$fixture"
  exit "$result"
}
trap cleanup EXIT

openssl rand -hex 32 > "$fixture/postgres.txt"
openssl rand -hex 32 > "$fixture/access.txt"
openssl rand -hex 32 > "$fixture/refresh.txt"
openssl rand -hex 24 > "$fixture/admin.txt"
openssl rand -hex 32 > "$fixture/backup.txt"
node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))" > "$fixture/fields.txt"
printf 'postgresql://nucare:%s@db:5432/nucare?schema=public\n' "$(<"$fixture/postgres.txt")" > "$fixture/database.txt"
# ไดเรกทอรี $fixture เป็น 0700 จาก umask 077; เปิดอ่านให้ uid 1000 (node) ใน container อ่าน /run/secrets/* ได้
chmod 644 "$fixture"/{postgres,database,access,refresh,admin,fields,backup}.txt
cat > "$env_file" <<EOF
NUCARE_RESOURCE_PREFIX=$project
NUCARE_POSTGRES_DB=nucare
NUCARE_POSTGRES_USER=nucare
NUCARE_PUBLIC_APP_ORIGIN=https://nucare.example.test
NUCARE_CLIENT_BIND_ADDRESS=127.0.0.1
NUCARE_CLIENT_PORT=0
NUCARE_CLIENT_ORIGIN=https://nucare.example.test
NUCARE_AUTH_COOKIE_SECURE=true
NUCARE_AUTH_COOKIE_ALLOW_INSECURE=false
NUCARE_EMAIL_PROVIDER=console
NUCARE_ALLOW_CONSOLE_EMAIL=true
NUCARE_STUDENT_AI_CHAT_ENABLED=false
NUCARE_EXECUTIVE_DETAILS_ENABLED=false
NUCARE_POSTGRES_PASSWORD_SECRET_FILE=$fixture/postgres.txt
NUCARE_DATABASE_URL_SECRET_FILE=$fixture/database.txt
NUCARE_JWT_ACCESS_SECRET_FILE=$fixture/access.txt
NUCARE_JWT_REFRESH_SECRET_FILE=$fixture/refresh.txt
FIELD_ENCRYPTION_KEYS_FILE=$fixture/fields.txt
NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE=$fixture/admin.txt
NUCARE_BACKUP_PASSPHRASE_SECRET_FILE=$fixture/backup.txt
EOF

set -a
source "$env_file"
set +a
ENV_FILE="$env_file" bash scripts/check-faculty-deploy.sh
"${compose[@]}" up --build --detach --wait --wait-timeout 180
"${compose[@]}" exec -T server npm run prisma:seed
"${compose[@]}" exec -T server npm run ghq28:seed
"${compose[@]}" exec -T server node <<'JS'
const { applyFileBackedEnvironmentVariables } = require('./dist/lib/env.js');
applyFileBackedEnvironmentVariables();
const { prisma } = require('./dist/lib/prisma.js');
const bcrypt = require('bcryptjs');
const password = bcrypt.hashSync(process.env.ADMIN_SEED_PASSWORD, 4);
prisma.user.createMany({ data: [
  { name: 'Compose student fixture', email: 'student@compose.test', role: 'STUDENT', password },
  { name: 'Compose executive fixture', email: 'executive@compose.test', role: 'EXECUTIVE', password },
  { name: 'Compose recipient fixture', email: 'recipient@compose.test', role: 'MENTAL_HEALTH', password },
] }).finally(() => prisma.$disconnect()).catch((error) => {
  console.error('Failed to create synthetic Compose accounts', error.code ?? error.name);
  process.exitCode = 1;
});
JS
for service in db server backup; do
  [[ -z "$(docker port "$project-$service")" ]]
done

upstream="$("${compose[@]}" port client 3000 | tr -d '\r')"
[[ "$upstream" == 127.0.0.1:* ]]
node --input-type=module - "$upstream" "$fixture/admin.txt" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [upstream, passwordFile] = process.argv.slice(2);
const publicOrigin = "https://nucare.example.test";
const request = async (path, expected, { cookie = "", body, method = body === undefined ? "GET" : "POST" } = {}) => {
  const response = await fetch("http://" + upstream + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    method,
    headers: { Cookie: cookie, Origin: publicOrigin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, expected, path);
  return response;
};
const assertNoStore = (response) => assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/i);

const sessionCookies = (response) => {
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  for (const name of ["accessToken", "refreshToken"]) {
    const cookie = cookies.find((value) => value.startsWith(name + "="));
    assert.equal(Boolean(cookie && /; Secure(?:;|$)/i.test(cookie) && /; HttpOnly(?:;|$)/i.test(cookie)), true, name);
  }
  return cookies.map((value) => value.split(";", 1)[0]).join("; ");
};

assert.match((await request("/", 200)).headers.get("strict-transport-security") ?? "", /max-age=[1-9]\d*/i);
const redirect = await request("/admin", 307);
assert.equal(new URL(redirect.headers.get("location")).origin, publicOrigin);
assert.equal((await (await request("/api/health", 200)).json()).ok, true);
assertNoStore(await request("/api/admin/system/health", 401));
const settings = await (await request("/api/site-settings/public", 200)).json();
assert.equal(settings.studentAiChatEnabled, false);
assert.equal(settings.executiveDetailsEnabled, false);

const login = await request("/api/auth/login", 200, {
  body: { identifier: "adminnucare@gmail.com", password: readFileSync(passwordFile, "utf8").trim() },
});
let cookie = sessionCookies(login);
const session = await request("/api/auth/session", 200, { cookie });
assertNoStore(session);
assert.equal((await session.json()).user.role, "ADMIN");
cookie = sessionCookies(await request("/api/auth/refresh", 200, { cookie, body: {} }));
const health = await (await request("/api/admin/system/health", 200, { cookie })).json();
assert.deepEqual(Object.keys(health).sort(), ["api", "backup", "database", "email", "ok", "timestamp"]);
assert.deepEqual(health.backup, { ok: true, state: "waiting", lastSuccessAt: null });
assert.deepEqual(health.email, { enabled: false });
assert.equal(health.api.ok, true);
assert.equal(health.database.ok, true);
for (const path of ["/api/admin/external-directory", "/api/admin/external-directory/status", "/api/admin/external-directory/catalog"]) {
  await request(path, 404, { cookie });
}
await request("/api/auth/logout", 200, { cookie, body: {} });
console.log("PASS Faculty Compose: migrations, proxy, secure cookies, login, refresh and retired routes");

const loginFixture = async (identifier) => sessionCookies(await request("/api/auth/login", 200, {
  body: { identifier, password: readFileSync(passwordFile, "utf8").trim() },
}));
const student = await loginFixture("student@compose.test");
const executive = await loginFixture("executive@compose.test");
assertNoStore(await request("/api/student/dashboard", 200, { cookie: student }));
assertNoStore(await request("/api/executive/dashboard", 200, { cookie: executive }));
for (const [path, fixture] of [
  ["/api/student/chat/personas", student], ["/api/executive/students", executive], ["/api/executive/referrals", executive],
]) {
  const denied = await request(path, 403, { cookie: fixture });
  assertNoStore(denied);
  assert.equal((await denied.json()).code, "FEATURE_DISABLED");
}
await request("/api/auth/logout", 200, { cookie: executive, body: {} });
console.log("PASS Faculty Compose: HSTS, private cache policy and baseline feature gates");
const recipient = await loginFixture("recipient@compose.test");
const recipientSession = await (await request("/api/auth/session", 200, { cookie: recipient })).json();
const recipientId = recipientSession.user.id;
assert.equal(typeof recipientId, "string");

// ตรวจ gate ความยินยอมข้อมูลสุขภาพ (PDPA) ก่อนส่งคำขอปรึกษา แล้วให้ความยินยอมผ่าน PUT /api/student/me/health-consent
const consentBefore = await (await request("/api/student/me/health-consent", 200, { cookie: student })).json();
assert.equal(consentBefore.granted, false);
const counselingBody = {
  specialistId: recipientId,
  note: "Synthetic counseling exercise",
  preferredChannel: "ONLINE",
};
const blocked = await (await request("/api/student/counseling-requests", 403, { cookie: student, body: counselingBody })).json();
assert.equal(blocked.code, "HEALTH_DATA_CONSENT_REQUIRED");
const consentAfter = await (await request("/api/student/me/health-consent", 200, {
  cookie: student,
  method: "PUT",
  body: { version: consentBefore.version, granted: true },
})).json();
assert.equal(consentAfter.granted, true);

const submitted = await (await request("/api/student/counseling-requests", 201, { cookie: student, body: counselingBody })).json();
const referralId = submitted.referral.id;
assert.equal(submitted.referral.status, "PENDING");
const conflict = await (await request("/api/student/counseling-requests", 409, { cookie: student, body: counselingBody })).json();
assert.equal(conflict.code, "ACTIVE_COUNSELING_REFERRAL");

const readReferralAlert = async () => {
  const { alerts } = await (await request("/api/alerts/me", 200, { cookie: recipient })).json();
  const matches = alerts.filter((alert) => alert.sourceId === referralId && alert.type === "REFERRAL_RECEIVED");
  assert.equal(matches.length, 1);
  return matches[0];
};
assert.equal((await readReferralAlert()).status, "OPEN");
const statusPath = `/api/mental-health/referrals/${referralId}/status`;
await request(statusPath, 403, { cookie: student, body: { status: "ACCEPTED" }, method: "PATCH" });
for (const status of ["ACCEPTED", "CLOSED"]) {
  const updated = await (await request(statusPath, 200, { cookie: recipient, body: { status, ...(status === "CLOSED" ? { closedReason: "Synthetic closure" } : {}) }, method: "PATCH" })).json();
  assert.equal(updated.referral.status, status);
  assert.equal((await readReferralAlert()).status, "CLOSED");
}
await request("/api/auth/logout", 200, { cookie: student, body: {} });
await request("/api/auth/logout", 200, { cookie: recipient, body: {} });
console.log("PASS Faculty Compose: health consent gate, counseling request delivery, role isolation and lifecycle");
JS

# สำรองจริงหนึ่งรอบ แล้วตรวจว่า API อ่านผลจาก volume ที่ใช้ร่วมกันได้
"${compose[@]}" exec -T backup sh -c "NUCARE_BACKUP_RUN_ONCE=true sh /usr/local/bin/backup-loop.sh"
"${compose[@]}" exec -T backup sh -c "NUCARE_BACKUP_CHECK=true sh /usr/local/bin/backup-loop.sh"
"${compose[@]}" exec -T server node -e \
  "require('./dist/lib/backup-status').readBackupStatus().then((s)=>{if(s?.state!=='ok')throw new Error('backup state '+s?.state)}).catch((e)=>{console.error(e.message);process.exitCode=1})"
echo "PASS Faculty Compose: backup status reaches the API"
# ไฟล์สำรองทุกไฟล์ต้องเข้ารหัส และถอดกลับเป็น dump ของ PostgreSQL ได้
"${compose[@]}" exec -T backup sh -c '
  set -eu
  [ -z "$(find /backups -type f -name "nucare-*" ! -name "*.enc")" ]
  dump="$(find /backups -name "nucare-*.dump.enc" | tail -n 1)"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$NUCARE_BACKUP_PASSPHRASE_FILE" -in "$dump" -out /tmp/check.dump
  pg_restore --list /tmp/check.dump > /dev/null
  rm -f /tmp/check.dump'
echo "PASS Faculty Compose: backup files are encrypted and can be decrypted"

# ซ้อม API หยุดทำงานและกลับมาพร้อม โดยใช้ container และฐานสังเคราะห์เดิม
await_client_health() {
  local expected=$1 health attempt
  for ((attempt = 0; attempt < 16; attempt++)); do
    health="$(docker inspect --type container --format '{{.State.Health.Status}}' "$project-client" | tr -d '\r')"
    if [[ "$health" == "$expected" ]]; then return 0; fi
    sleep 5
  done
  printf 'Expected client health %s, observed %s\n' "$expected" "$health" >&2
  return 1
}
"${compose[@]}" stop --timeout 5 server
await_client_health unhealthy
"${compose[@]}" up --no-build --detach --wait --wait-timeout 120 server
await_client_health healthy
"${compose[@]}" exec -T client node <<'JS'
const assert = require('node:assert/strict');
fetch('http://127.0.0.1:3000/api/health', { signal: AbortSignal.timeout(5000) })
  .then(async (response) => {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
JS
persisted="$("${compose[@]}" exec -T db psql -U nucare -d nucare -X -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) FILTER (WHERE r.status = 'CLOSED')
FROM "CaseReferral" r JOIN "User" u ON u.id = r."studentId"
WHERE u.email = 'student@compose.test';
SQL
)"
[[ "${persisted//$'\r'/}" == 1 ]]
"${compose[@]}" exec -T server node <<'JS'
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { prisma } = require('./dist/lib/prisma');
const { backfillEncryptedFields } = require('./dist/lib/field-encryption-backfill');
const raw = new PrismaClient();

async function checkEncryption() {
  const student = await prisma.user.findUniqueOrThrow({
    where: { email: 'student@compose.test' },
    select: { id: true, studentReferrals: { select: { id: true, studentRequestNote: true } } },
  });
  const [existing] = student.studentReferrals;
  assert.equal(existing.studentRequestNote, 'Synthetic counseling exercise');
  const stored = await raw.caseReferral.findUniqueOrThrow({ where: { id: existing.id } });
  assert.match(stored.studentRequestNote, /^enc:v1:k1:/);

  const room = await raw.openConsultationRoom.create({ data: { studentId: student.id, mode: 'ANONYMOUS', expiresAt: new Date(Date.now() + 600_000) } });
  const where = { roomId_sequence: { roomId: room.id, sequence: 501 } };
  await raw.openConsultationMessage.createMany({ data: Array.from({ length: 501 }, (_, index) => ({
    roomId: room.id, sequence: index + 1, author: 'STUDENT', clientMessageId: String(index), body: 'Legacy fixture',
  })) });
  const readLast = () => raw.openConsultationMessage.findUniqueOrThrow({ where });
  await backfillEncryptedFields(raw, true);
  assert.equal((await readLast()).body, 'Legacy fixture');
  await backfillEncryptedFields(raw, false);
  const backfilled = (await readLast()).body;
  assert.match(backfilled, /^enc:v1:k1:/);
  const messages = await prisma.openConsultationRoom.findUniqueOrThrow({
    where: { id: room.id },
    include: { messages: { orderBy: { sequence: 'asc' } } },
  });
  assert.equal(messages.messages.length, 501);
  assert.ok(messages.messages.every(({ body }) => body === 'Legacy fixture'));
  await backfillEncryptedFields(raw, false);
  assert.equal((await readLast()).body, backfilled);
  assert.equal((await raw.caseReferral.findUniqueOrThrow({ where: { id: existing.id } })).studentRequestNote, stored.studentRequestNote);
}

checkEncryption().catch((error) => {
  console.error('Field encryption integration failed', error.code ?? error.name);
  process.exitCode = 1;
}).finally(() => Promise.all([prisma.$disconnect(), raw.$disconnect()]));
JS
printf '%s\n' 'PASS Faculty Compose: unavailable API detected, recovery confirmed and closed counseling request retained'
