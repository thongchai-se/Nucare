#!/bin/sh
# Nightly PostgreSQL (pg_dump -Fc) + upload volumes backup loop for NUCare.
# POSIX sh only (runs inside postgres:15-alpine).
set -eu
umask 077

BACKUP_DIR="${NUCARE_BACKUP_DIR:-/backups}"
UPLOADS_DIR="${NUCARE_BACKUP_UPLOADS_DIR:-/uploads}"
RETENTION_DAYS="${NUCARE_BACKUP_RETENTION_DAYS:-14}"
BACKUP_HOUR="${NUCARE_BACKUP_HOUR:-2}"
INTERVAL_SECONDS="${NUCARE_BACKUP_INTERVAL_SECONDS:-}"
PASSPHRASE_FILE="${NUCARE_BACKUP_PASSPHRASE_FILE:-}"
RUN_ONCE="${NUCARE_BACKUP_RUN_ONCE:-false}"
RUN_ON_START="${NUCARE_BACKUP_ON_START:-false}"
STATUS_DIR="${NUCARE_BACKUP_STATUS_DIR:-}"
CHECK="${NUCARE_BACKUP_CHECK:-false}"
# สำรองทุกคืน เผื่อสองชั่วโมงให้งานทำเสร็จ ต้องตรงกับ BACKUP_OVERDUE_MS ใน server/src/lib/backup-status.ts
OVERDUE_SECONDS=93600

log() {
  printf '%s [backup] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$1"
}

err() {
  printf '%s [backup] ERROR: %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$1" >&2
}

# บันทึกเวลาให้ API อ่าน เขียนไฟล์ชั่วคราวก่อนเพื่อไม่ให้อ่านเจอไฟล์ครึ่งเดียว
mark() {
  [ -n "$STATUS_DIR" ] || return 0
  { date +%s > "$STATUS_DIR/.$1.tmp" && chmod 644 "$STATUS_DIR/.$1.tmp" \
    && mv -f -- "$STATUS_DIR/.$1.tmp" "$STATUS_DIR/$1"; } || err "cannot write backup status: $1"
}

read_mark() {
  value="$(cat "$STATUS_DIR/$1" 2>/dev/null || true)"
  case "$value" in ''|*[!0-9]*) value=0 ;; esac
  printf '%s\n' "$value"
}

# healthcheck: ไม่ผ่านเมื่อรอบล่าสุดล้มเหลวหรือเกินกำหนด
check_status() {
  [ -d "$BACKUP_DIR" ] && [ -w "$BACKUP_DIR" ] || return 1
  [ -n "$STATUS_DIR" ] || return 0
  success="$(read_mark last-success)"
  failure="$(read_mark last-failure)"
  [ "$failure" -le "$success" ] || return 1
  since="$success"
  [ "$since" -gt 0 ] || since="$(read_mark started)"
  [ $(( $(date +%s) - since )) -le "$OVERDUE_SECONDS" ]
}

if [ "$CHECK" = "true" ]; then
  check_status
  exit $?
fi

is_non_neg_int() {
  case "$1" in
    ''|*[!0-9]*) return 1 ;;
    *) return 0 ;;
  esac
}

if ! is_non_neg_int "$RETENTION_DAYS" || [ "$RETENTION_DAYS" -lt 1 ]; then
  err "NUCARE_BACKUP_RETENTION_DAYS must be a positive integer (got: $RETENTION_DAYS)"
  exit 1
fi

BACKUP_HOUR="${BACKUP_HOUR#0}"
[ -n "$BACKUP_HOUR" ] || BACKUP_HOUR=0
if ! is_non_neg_int "$BACKUP_HOUR" || [ "$BACKUP_HOUR" -gt 23 ]; then
  err "NUCARE_BACKUP_HOUR must be 0..23 (got: $BACKUP_HOUR)"
  exit 1
fi

if [ -n "$INTERVAL_SECONDS" ]; then
  if ! is_non_neg_int "$INTERVAL_SECONDS" || [ "$INTERVAL_SECONDS" -lt 1 ]; then
    err "NUCARE_BACKUP_INTERVAL_SECONDS must be a positive integer"
    exit 1
  fi
fi

load_pgpassword() {
  if [ -n "${POSTGRES_PASSWORD_FILE:-}" ]; then
    if [ ! -f "$POSTGRES_PASSWORD_FILE" ] || [ ! -r "$POSTGRES_PASSWORD_FILE" ]; then
      err "POSTGRES_PASSWORD_FILE not readable: $POSTGRES_PASSWORD_FILE"
      return 1
    fi
    PGPASSWORD="$(tr -d '\r\n' < "$POSTGRES_PASSWORD_FILE")"
    if [ -z "$PGPASSWORD" ]; then
      err "POSTGRES_PASSWORD_FILE is empty: $POSTGRES_PASSWORD_FILE"
      return 1
    fi
    export PGPASSWORD
  fi
}

encrypt_file() {
  src="$1"
  [ -n "$PASSPHRASE_FILE" ] || return 0
  if [ ! -f "$PASSPHRASE_FILE" ] || [ ! -r "$PASSPHRASE_FILE" ] || [ ! -s "$PASSPHRASE_FILE" ]; then
    err "NUCARE_BACKUP_PASSPHRASE_FILE is missing, unreadable, or empty: $PASSPHRASE_FILE"
    rm -f -- "$src"
    return 1
  fi

  if command -v age >/dev/null 2>&1 && grep -Eq '^age1[0-9a-z]+$' "$PASSPHRASE_FILE"; then
    tmp="${src}.age.tmp"
    if age -R "$PASSPHRASE_FILE" -o "$tmp" "$src"; then
      mv -f -- "$tmp" "${src}.age"
      rm -f -- "$src"
      return 0
    fi
    rm -f -- "$tmp" "$src"
    err "age encryption failed for $src"
    return 1
  fi

  if command -v openssl >/dev/null 2>&1; then
    tmp="${src}.enc.tmp"
    if openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$PASSPHRASE_FILE" -in "$src" -out "$tmp"; then
      mv -f -- "$tmp" "${src}.enc"
      rm -f -- "$src"
      return 0
    fi
    rm -f -- "$tmp" "$src"
    err "openssl encryption failed for $src"
    return 1
  fi

  rm -f -- "$src"
  err "NUCARE_BACKUP_PASSPHRASE_FILE is set, but neither age nor openssl is installed in this container"
  return 1
}

archive_upload_dir() {
  vol="$1"
  stamp="$2"
  target_dir="${UPLOADS_DIR}/${vol}"
  if [ ! -d "$target_dir" ]; then
    log "skip upload archive '${vol}' (directory not present yet)"
    return 0
  fi

  tmp_tar="${BACKUP_DIR}/.nucare-${vol}-${stamp}.tar.gz.tmp"
  final_tar="${BACKUP_DIR}/nucare-${vol}-${stamp}.tar.gz"
  if ! tar -czf "$tmp_tar" -C "$target_dir" .; then
    rm -f -- "$tmp_tar"
    err "tar failed for ${vol}"
    return 1
  fi
  mv -f -- "$tmp_tar" "$final_tar" || return 1
  encrypt_file "$final_tar"
}

prune_old_backups() {
  find "$BACKUP_DIR" -maxdepth 1 -type f \
    \( -name 'nucare-*.dump' -o -name 'nucare-*.dump.enc' -o -name 'nucare-*.dump.age' \
       -o -name 'nucare-*.tar.gz' -o -name 'nucare-*.tar.gz.enc' -o -name 'nucare-*.tar.gz.age' \) \
    -mtime +"$RETENTION_DAYS" -exec rm -f -- {} +
  find "$BACKUP_DIR" -maxdepth 1 -type f -name '.nucare-*.tmp' -mtime +0 -exec rm -f -- {} +
}

run_backup() {
  if create_backup; then
    mark last-success
    return 0
  fi
  mark last-failure
  return 1
}

create_backup() {
  load_pgpassword || return 1
  mkdir -p "$BACKUP_DIR" || return 1
  stamp="$(date +%Y%m%d-%H%M%S)"
  log "starting backup set ${stamp}"

  tmp_dump="${BACKUP_DIR}/.nucare-${stamp}.dump.tmp"
  final_dump="${BACKUP_DIR}/nucare-${stamp}.dump"
  if ! pg_dump -Fc -f "$tmp_dump"; then
    rm -f -- "$tmp_dump"
    err "pg_dump failed"
    return 1
  fi
  if [ ! -s "$tmp_dump" ]; then
    rm -f -- "$tmp_dump"
    err "pg_dump produced an empty file"
    return 1
  fi
  mv -f -- "$tmp_dump" "$final_dump" || return 1
  encrypt_file "$final_dump" || return 1

  for vol in site-media profiles activity-photos; do
    archive_upload_dir "$vol" "$stamp" || return 1
  done

  prune_old_backups
  log "completed backup set ${stamp} (retention=${RETENTION_DAYS}d)"
}

seconds_until_next_run() {
  if [ -n "$INTERVAL_SECONDS" ]; then
    printf '%s\n' "$INTERVAL_SECONDS"
    return 0
  fi

  now_h="$(date +%H)"
  now_m="$(date +%M)"
  now_s="$(date +%S)"
  now_h="${now_h#0}"; [ -n "$now_h" ] || now_h=0
  now_m="${now_m#0}"; [ -n "$now_m" ] || now_m=0
  now_s="${now_s#0}"; [ -n "$now_s" ] || now_s=0

  now_sec=$(( now_h * 3600 + now_m * 60 + now_s ))
  target_sec=$(( BACKUP_HOUR * 3600 ))
  wait_sec=$(( target_sec - now_sec ))
  if [ "$wait_sec" -le 0 ]; then
    wait_sec=$(( wait_sec + 86400 ))
  fi
  printf '%s\n' "$wait_sec"
}

stop=0
sleep_pid=""
on_term() {
  stop=1
  if [ -n "$sleep_pid" ]; then
    kill "$sleep_pid" 2>/dev/null || true
  fi
}
trap on_term TERM INT

if [ "$RUN_ONCE" = "true" ]; then
  run_backup
  exit $?
fi

[ -z "$STATUS_DIR" ] || [ -f "$STATUS_DIR/started" ] || mark started

# เครื่องปิดข้ามรอบหรือรอบก่อนล้มเหลว ให้สำรองทันทีแทนการรอคืนถัดไป
if [ "$RUN_ON_START" = "true" ] || ! check_status; then
  run_backup || err "initial backup failed; continuing schedule"
fi

log "scheduler started (hour=${BACKUP_HOUR}:00, retention=${RETENTION_DAYS}d, encrypted=$([ -n "$PASSPHRASE_FILE" ] && printf yes || printf no))"

while [ "$stop" -eq 0 ]; do
  wait_sec="$(seconds_until_next_run)"
  log "next backup in ${wait_sec}s"
  sleep "$wait_sec" &
  sleep_pid=$!
  wait "$sleep_pid" || true
  sleep_pid=""
  [ "$stop" -eq 0 ] || break
  run_backup || err "scheduled backup failed; existing backups preserved"
done

log "stopping cleanly"
