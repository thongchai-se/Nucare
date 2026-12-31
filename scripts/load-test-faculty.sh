#!/usr/bin/env bash
# วัดว่าชุด Docker ของคณะรับผู้ใช้ตาม TOR ได้หรือไม่ (นักศึกษา 1,000 คน พร้อมกัน 300 คน ตอบภายใน 3 วินาที)
# ใช้ฐานข้อมูลและบัญชีสังเคราะห์ในโปรเจกต์ Compose แยก แล้วลบทิ้งเมื่อจบ
# LOAD_CPUS คือจำนวนคอร์ที่ทั้งสาม container ใช้ร่วมกัน เหมือนเครื่องเซิร์ฟเวอร์ที่มีเท่านั้นคอร์ (ค่าเริ่มต้น 2)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
while IFS= read -r name; do unset "$name"; done < <(compgen -e NUCARE_)
unset FIELD_ENCRYPTION_KEYS_FILE
fixture="$(mktemp -d ./.env.faculty.load-XXXXXX)"
project="nucare-load-$(openssl rand -hex 4)"
env_file="$fixture/compose.env"
limits="$fixture/limits.yml"
compose=(docker compose -p "$project" --env-file "$env_file" -f docker-compose.faculty.yml -f "$limits")

cleanup() {
  local result=$?
  if [[ -f "$env_file" ]]; then
    [[ "$result" -eq 0 ]] || "${compose[@]}" logs --tail=40 server || true
    "${compose[@]}" down --volumes --rmi local --timeout 10 || result=1
  fi
  rm -f -- "$fixture"/*.txt "$env_file" "$limits"
  rmdir -- "$fixture"
  exit "$result"
}
trap cleanup EXIT

cores="0-$((${LOAD_CPUS:-2} - 1))"
printf 'services:\n' > "$limits"
for service in db server client; do printf '  %s:\n    cpuset: "%s"\n' "$service" "$cores" >> "$limits"; done

for name in postgres access refresh admin backup; do openssl rand -hex 32 > "$fixture/$name.txt"; done
node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))" > "$fixture/fields.txt"
printf 'postgresql://nucare:%s@db:5432/nucare?schema=public\n' "$(<"$fixture/postgres.txt")" > "$fixture/database.txt"
chmod 644 "$fixture"/*.txt
cat > "$env_file" <<ENV
NUCARE_RESOURCE_PREFIX=$project
NUCARE_POSTGRES_DB=nucare
NUCARE_POSTGRES_USER=nucare
NUCARE_PUBLIC_APP_ORIGIN=https://nucare.example.test
NUCARE_CLIENT_BIND_ADDRESS=127.0.0.1
NUCARE_CLIENT_PORT=0
NUCARE_EMAIL_PROVIDER=console
NUCARE_ALLOW_CONSOLE_EMAIL=true
NUCARE_POSTGRES_PASSWORD_SECRET_FILE=$fixture/postgres.txt
NUCARE_DATABASE_URL_SECRET_FILE=$fixture/database.txt
NUCARE_JWT_ACCESS_SECRET_FILE=$fixture/access.txt
NUCARE_JWT_REFRESH_SECRET_FILE=$fixture/refresh.txt
FIELD_ENCRYPTION_KEYS_FILE=$fixture/fields.txt
NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE=$fixture/admin.txt
NUCARE_BACKUP_PASSPHRASE_SECRET_FILE=$fixture/backup.txt
ENV

"${compose[@]}" up --build --detach --wait --wait-timeout 240 db server client
"${compose[@]}" exec -T server npm run --silent ghq28:seed
"${compose[@]}" exec -T server node < scripts/load-test-seed.cjs
status=0
# ยิงจากในเครือข่าย Docker เพื่อไม่ให้ตัวส่งต่อพอร์ตของเครื่องที่ทดสอบเป็นคอขวด
LOAD_PASSWORD="$(<"$fixture/admin.txt")" docker run --rm --interactive --network "${project}_edge" \
  --env LOAD_PASSWORD --env LOAD_USERS --env LOAD_MIX_SECONDS --entrypoint node "$project-client" \
  --input-type=module - client:3000 < scripts/load-test-run.mjs || status=$?
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' "$project-db" "$project-server" "$project-client"
exit "$status"
