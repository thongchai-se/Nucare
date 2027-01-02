#!/usr/bin/env bash
# ติดตั้งหรืออัปเดต NUCare บนเซิร์ฟเวอร์คณะ: ตรวจค่า → สำรองข้อมูลเดิม → build → เปิดระบบ → เข้ารหัสข้อมูลเดิม → ตรวจสุขภาพ
# ใช้: bash scripts/deploy-faculty.sh            (อัปเดตหรือเปิดระบบ)
#      bash scripts/deploy-faculty.sh --seed-admin (ติดตั้งครั้งแรก สร้างบัญชี Admin และแบบประเมิน GHQ-28 ด้วย)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

ENV_FILE="${ENV_FILE:-.env.faculty}"
seed_admin=false
case "${1:-}" in
  "") ;;
  --seed-admin) seed_admin=true ;;
  *) printf 'ERR ไม่รู้จักตัวเลือก %s\n' "$1" >&2; exit 2 ;;
esac

[[ -f "$ENV_FILE" ]] || { printf 'ERR ไม่พบ %s\n' "$ENV_FILE" >&2; exit 1; }
resolved="$(docker compose --env-file "$ENV_FILE" -f docker-compose.faculty.yml config --environment)"
value() { sed -n "s/^$1=//p" <<< "${resolved//$'\r'/}" | tail -n 1; }

# เซิร์ฟเวอร์ที่ติดตั้งก่อนมีการเข้ารหัสไฟล์สำรองยังไม่มีไฟล์นี้ สร้างให้ครั้งเดียวโดยไม่พิมพ์ค่า
passphrase_file="$(value NUCARE_BACKUP_PASSPHRASE_SECRET_FILE)"
passphrase_file="${passphrase_file:-./secrets/backup_passphrase.txt}"
if [[ ! -e "$passphrase_file" ]]; then
  (umask 077; set -o noclobber; mkdir -p "$(dirname "$passphrase_file")"; openssl rand -hex 32 > "$passphrase_file")
  printf 'สำคัญ: สร้างรหัสไฟล์สำรองที่ %s แล้ว เก็บสำเนาไว้นอกเครื่อง ถ้าหายจะเปิดไฟล์สำรองไม่ได้\n' "$passphrase_file"
fi

tls="$(value NUCARE_TLS_ENABLED)"
if [[ "$tls" == true ]]; then
  certificate="$(value NUCARE_TLS_CERTIFICATE_FILE)" key="$(value NUCARE_TLS_KEY_FILE)"
  bash scripts/create-faculty-tls-certificate.sh "$(value NUCARE_PUBLIC_APP_ORIGIN)" \
    "${certificate:-./secrets/faculty/tls_certificate.pem}" "${key:-./secrets/faculty/tls_key.pem}"
fi

ENV_FILE="$ENV_FILE" bash scripts/check-faculty-deploy.sh
project="$(value NUCARE_RESOURCE_PREFIX)"
compose=(docker compose -p "${project:-nucare}" --env-file "$ENV_FILE" -f docker-compose.faculty.yml)
[[ "$(value NUCARE_EMAIL_PROVIDER)" != smtp ]] || compose+=(-f docker-compose.faculty.smtp.yml)
case "$(value NUCARE_AUTH_LOGIN_MODE)" in both|sso) compose+=(-f docker-compose.faculty.sso.yml) ;; esac
[[ "$(value NUCARE_STUDENT_AI_CHAT_ENABLED)" != true ]] || compose+=(-f docker-compose.faculty.ai.yml)
[[ "$tls" != true ]] || compose+=(-f docker-compose.faculty.tls.yml)

# หยุดก่อนแตะระบบเดิมถ้าสำรองไม่สำเร็จ เพราะ migration จะรันตอน server เริ่ม
if [[ -n "$("${compose[@]}" ps --status running --quiet backup)" ]]; then
  echo "-- backup before update --"
  "${compose[@]}" exec -T backup env NUCARE_BACKUP_RUN_ONCE=true /bin/sh /usr/local/bin/backup-loop.sh
elif [[ -n "$("${compose[@]}" ps --all --quiet db)" ]]; then
  echo "ERR พบฐานข้อมูลเดิมแต่ service backup ไม่ทำงาน ให้เปิดและสำรองข้อมูลก่อนอัปเดต" >&2
  exit 1
fi

echo "-- build --"
"${compose[@]}" build backup
"${compose[@]}" build server
"${compose[@]}" build client
echo "-- start --"
"${compose[@]}" up -d --wait --wait-timeout 240

if [[ "$seed_admin" == true ]]; then
  "${compose[@]}" exec -T server npm run prisma:seed
  "${compose[@]}" exec -T server npm run ghq28:seed
fi

# ข้อมูลที่บันทึกก่อนรุ่นนี้ยังอ่านได้ในฐานข้อมูล คำสั่งนี้ข้ามค่าที่เข้ารหัสแล้ว จึงรันซ้ำได้ทุกครั้งที่อัปเดต
echo "-- encrypt existing health data --"
"${compose[@]}" exec -T server node dist/lib/field-encryption-backfill.js

"${compose[@]}" exec -T client node -e \
  "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>{console.log('ready',r.status);process.exitCode=r.ok?0:1}).catch(()=>{process.exitCode=1})"
if [[ "$tls" == true ]]; then
  # Compose ไม่สร้าง container ใหม่เมื่อแก้เฉพาะเนื้อหาไฟล์ config จึงสั่งอ่านใหม่
  "${compose[@]}" restart tls
  "${compose[@]}" exec -T tls curl -kfsS --retry 5 --retry-all-errors -o /dev/null -w 'https %{http_code}\n' https://127.0.0.1:8443/api/health/ready
fi
"${compose[@]}" ps
echo "OK  ระบบพร้อมหลัง reverse proxy ตรวจต่อที่ $(value NUCARE_PUBLIC_APP_ORIGIN)/api/health"
