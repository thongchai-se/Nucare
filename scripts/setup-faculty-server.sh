#!/usr/bin/env bash
# สร้าง .env.faculty และ secret files ครั้งแรกบนเซิร์ฟเวอร์คณะ
# ใช้: bash scripts/setup-faculty-server.sh https://โดเมนจริง
# ไม่เขียนทับไฟล์เดิม และไม่พิมพ์ค่า secret ออกหน้าจอ
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077

die() { printf 'ERR %s\n' "$1" >&2; exit 1; }

origin="${1:-}"
[[ "$origin" =~ ^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$ ]] ||
  die "ระบุโดเมนแบบ https:// ตัวพิมพ์เล็ก ไม่มี path หรือ / ท้าย เช่น https://nucare.example.org"
[[ "$origin" != *example.org* ]] || die "ใช้โดเมนจริงของคณะแทนโดเมนตัวอย่าง"
command -v openssl >/dev/null 2>&1 || die "ไม่พบ openssl"
[[ -f .env.faculty.example ]] || die "ไม่พบ .env.faculty.example"
[[ ! -e .env.faculty ]] || die ".env.faculty มีอยู่แล้ว จึงไม่เขียนทับ"

dir=secrets/faculty
names=(postgres_password database_url jwt_access_secret jwt_refresh_secret field_encryption_keys admin_seed_password backup_passphrase)
for name in "${names[@]}"; do
  [[ ! -e "$dir/$name.txt" ]] || die "$dir/$name.txt มีอยู่แล้ว จึงไม่เขียนทับ"
done

mkdir -p "$dir"
chmod 700 "$dir"
set -o noclobber
db_password="$(openssl rand -hex 32)"
printf '%s\n' "$db_password" > "$dir/postgres_password.txt"
printf 'postgresql://nucare:%s@db:5432/nucare?schema=public\n' "$db_password" > "$dir/database_url.txt"
unset db_password
openssl rand -base64 48 > "$dir/jwt_access_secret.txt"
openssl rand -base64 48 > "$dir/jwt_refresh_secret.txt"
printf 'k1:%s\n' "$(openssl rand -base64 32)" > "$dir/field_encryption_keys.txt"
openssl rand -hex 12 > "$dir/admin_seed_password.txt"
openssl rand -hex 32 > "$dir/backup_passphrase.txt"
chmod 600 "$dir"/*.txt

sed -e "s|^NUCARE_PUBLIC_APP_ORIGIN=.*|NUCARE_PUBLIC_APP_ORIGIN=$origin|" \
    -e 's|=\./secrets/\([a-z_]*\.txt\)|=./secrets/faculty/\1|' \
    .env.faculty.example > .env.faculty
chmod 600 .env.faculty

# API รันเป็น uid 1000 ใน container และต้องอ่าน secret ที่ mount จากโฮสต์ได้
if [[ "$(id -u)" == 0 ]]; then
  chown 1000:1000 "$dir"/*.txt
elif [[ "$(id -u)" != 1000 ]]; then
  printf 'ต้องรันเพิ่ม: sudo chown 1000:1000 %s/*.txt แล้วรันสคริปต์ deploy ด้วย sudo\n' "$dir"
fi

cat <<EOF
OK  สร้าง .env.faculty และ secrets ใน $dir แล้ว
สำคัญ: เก็บสำเนาสองไฟล์นี้ไว้นอกเครื่อง
  $dir/field_encryption_keys.txt ถ้าหายจะอ่านข้อมูลสุขภาพที่เข้ารหัสไม่ได้
  $dir/backup_passphrase.txt ถ้าหายจะเปิดไฟล์สำรองไม่ได้
ขั้นต่อไป: bash scripts/deploy-faculty.sh
EOF
