#!/bin/sh
# ทดสอบสถานะสำรองด้วย pg_dump จำลอง ไม่ต่อฐานข้อมูลจริง
set -eu
loop=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/backup-loop.sh
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir "$scratch/bin" "$scratch/backups" "$scratch/status" "$scratch/uploads"
cat > "$scratch/bin/pg_dump" <<'SH'
#!/bin/sh
[ "${FAKE_DUMP_FAIL:-}" != true ] || exit 1
printf 'synthetic dump' > "$3"
SH
chmod +x "$scratch/bin/pg_dump"
PATH="$scratch/bin:$PATH"
export PATH NUCARE_BACKUP_DIR="$scratch/backups" NUCARE_BACKUP_STATUS_DIR="$scratch/status" NUCARE_BACKUP_UPLOADS_DIR="$scratch/uploads"

check() { NUCARE_BACKUP_CHECK=true sh "$loop"; }
expect() {
  want=$1; label=$2
  if check; then got=healthy; else got=unhealthy; fi
  [ "$got" = "$want" ] || { echo "FAIL $label: $got" >&2; exit 1; }
}
now=$(date +%s)

expect unhealthy "no marks"
echo "$now" > "$scratch/status/started"; expect healthy "new installation waits for the first run"
echo $((now - 100000)) > "$scratch/status/started"; expect unhealthy "first run never happened"

NUCARE_BACKUP_RUN_ONCE=true sh "$loop" > /dev/null; expect healthy "successful run"
[ -n "$(find "$scratch/backups" -name 'nucare-*.dump')" ]

echo $((now - 10)) > "$scratch/status/last-success"
if FAKE_DUMP_FAIL=true NUCARE_BACKUP_RUN_ONCE=true sh "$loop" > /dev/null 2>&1; then echo "FAIL failed dump returned success" >&2; exit 1; fi
expect unhealthy "failed run"
rm "$scratch/status/last-failure"; expect healthy "recovered"
echo $((now - 100000)) > "$scratch/status/last-success"; expect unhealthy "overdue"
echo "PASS backup status"
