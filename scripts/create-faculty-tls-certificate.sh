#!/usr/bin/env bash
# สร้างใบรับรองที่ใช้เฉพาะระหว่าง reverse proxy ของมหาวิทยาลัยกับเครื่องนี้ ผู้ใช้เห็นใบรับรองของมหาวิทยาลัย
# ใช้: create-faculty-tls-certificate.sh <https origin> <ไฟล์ใบรับรอง> <ไฟล์กุญแจ>  ไม่เขียนทับไฟล์เดิม
set -euo pipefail
umask 077
origin="$1" certificate="$2" key="$3"
if [[ -s "$certificate" && -s "$key" ]]; then exit 0; fi
if [[ -e "$certificate" || -e "$key" ]]; then
  printf 'ERR พบ %s หรือ %s เพียงไฟล์เดียวหรือไฟล์ว่าง ตรวจก่อนสร้างใหม่\n' "$certificate" "$key" >&2
  exit 1
fi
host="${origin#https://}"
host="${host%%:*}"
mkdir -p "$(dirname "$certificate")" "$(dirname "$key")"
# ใช้ไฟล์ตั้งค่าแทน -subj เพราะ Git Bash แปลงค่าที่ขึ้นต้นด้วย / เป็น path
config="$(mktemp)"
trap 'rm -f -- "$config"' EXIT
printf '[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=%s\n[ext]\nsubjectAltName=DNS:%s\n' "$host" "$host" > "$config"
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$config" -keyout "$key" -out "$certificate" 2>/dev/null
echo "OK  สร้างใบรับรองภายในที่ $certificate แล้ว"
