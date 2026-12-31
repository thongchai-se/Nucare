#!/usr/bin/env bash
# ทดสอบสคริปต์ตั้งค่าในโฟลเดอร์ชั่วคราว โดยไม่แตะ secret จริง
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/scripts"
cp "$repo/scripts/setup-faculty-server.sh" "$scratch/scripts/"
cp "$repo/.env.faculty.example" "$scratch/"
run() { bash "$scratch/scripts/setup-faculty-server.sh" "$@"; }

for bad in "" http://nucare.test https://nucare.test/ https://nucare.test/path 'https://a b' https://nucare.example.org 'https://x|y'; do
  if run "$bad" >/dev/null 2>&1; then echo "accepted invalid origin: $bad" >&2; exit 1; fi
  [[ ! -e "$scratch/.env.faculty" && ! -e "$scratch/secrets" ]]
done

output="$(run https://nucare.faculty.test)"
env_file="$scratch/.env.faculty"
grep -qx 'NUCARE_PUBLIC_APP_ORIGIN=https://nucare.faculty.test' "$env_file"
secrets="$scratch/secrets/faculty"
# ทุก path ที่ไฟล์ env อ้างต้องตรงกับไฟล์ที่สร้าง (ยกเว้น AI ที่เปิดภายหลัง)
while IFS='=' read -r key path; do
  [[ "$key" == NUCARE_AI_API_KEY_SECRET_FILE ]] || [[ -s "$scratch/$path" ]] || { echo "missing $key" >&2; exit 1; }
done < <(grep -E '^[A-Z_]+_FILE=\./' "$env_file")
grep -qF "$(<"$secrets/postgres_password.txt")" "$secrets/database_url.txt"
[[ "$(<"$secrets/jwt_access_secret.txt")" != "$(<"$secrets/jwt_refresh_secret.txt")" ]]
[[ "$(sed 's/^k1://' "$secrets/field_encryption_keys.txt" | openssl base64 -d -A | wc -c)" -eq 32 ]]
[[ "$(tr -d '\r\n' < "$secrets/backup_passphrase.txt" | wc -c)" -eq 64 ]]
for file in "$secrets"/*.txt; do [[ "$output" != *"$(<"$file")"* ]]; done

before="$(cat "$secrets"/*.txt | openssl dgst -sha256)"
if run https://other.faculty.test >/dev/null 2>&1; then echo "overwrote existing config" >&2; exit 1; fi
rm "$env_file"
if run https://other.faculty.test >/dev/null 2>&1; then echo "overwrote existing secrets" >&2; exit 1; fi
[[ "$(cat "$secrets"/*.txt | openssl dgst -sha256)" == "$before" ]]
echo "PASSED: faculty setup"
