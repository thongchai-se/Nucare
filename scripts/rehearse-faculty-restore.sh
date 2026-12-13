#!/usr/bin/env bash
# ตรวจ custom-format dump ในฐานใหม่ภายใน container ชั่วคราวที่ไม่มีเครือข่าย
set -euo pipefail

usage() {
  printf 'Usage: bash %s BACKUP.dump [--expect-fixtures] [--media-archive MEDIA.tar.gz]\n' "$0" >&2
  exit 2
}
[[ $# -gt 0 ]] || usage
if [[ ! -f "$1" || ! -s "$1" ]]; then
  printf 'Backup must be a nonempty file\n' >&2
  exit 2
fi

dump="$1"
shift
scripts="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
expect_fixtures=0
media_archive=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --expect-fixtures) [[ $expect_fixtures == 0 ]] || usage; expect_fixtures=1; shift ;;
    --media-archive) [[ $# -ge 2 && -z "$media_archive" && -s "$2" && -f "$2" ]] || usage; media_archive="$2"; shift 2 ;;
    *) usage ;;
  esac
done

mount_path() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -am "$1"
  else printf '%s/%s\n' "$(cd -- "$(dirname -- "$1")" && pwd -P)" "$(basename -- "$1")"; fi
}
if command -v cygpath >/dev/null 2>&1; then
  export MSYS_NO_PATHCONV=1
fi
mounts=(--mount "type=bind,source=$(mount_path "$scripts/verify-faculty-restore.sql"),target=/verify.sql,readonly")
if [[ -n "$media_archive" ]]; then
  mounts+=(
    --mount "type=bind,source=$(mount_path "$scripts/verify-faculty-media.sh"),target=/verify-media.sh,readonly"
    --mount "type=bind,source=$(mount_path "$media_archive"),target=/backup-media.tar.gz,readonly"
  )
fi

started=$SECONDS

docker run --rm -i --network none --user postgres \
  --tmpfs /var/lib/postgresql/data:rw,mode=1777 \
  "${mounts[@]}" \
  -e PGDATA=/var/lib/postgresql/data/rehearsal -e PGHOST=/tmp -e PGUSER=postgres \
  -e "EXPECT_FIXTURES=$expect_fixtures" \
  postgres:15-alpine sh -ec '
    initdb -A trust -D "$PGDATA" >/tmp/initdb.log 2>&1 || { cat /tmp/initdb.log >&2; exit 1; }
    pg_ctl -D "$PGDATA" -l /tmp/postgres.log -o "-k /tmp -c listen_addresses=" -w start >/dev/null
    trap '\''pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null'\'' EXIT
    createdb nucare_restore
    if ! pg_restore --single-transaction --exit-on-error --no-owner --no-privileges -d nucare_restore >/tmp/restore.log 2>&1; then
      printf "%s\n" "Restore failed while reading or applying the archive" >&2
      exit 1
    fi
    psql -X -v ON_ERROR_STOP=1 -v expect_fixtures="$EXPECT_FIXTURES" -d nucare_restore -f /verify.sql
    if [ -f /backup-media.tar.gz ]; then
      psql -X -At -v ON_ERROR_STOP=1 -d nucare_restore \
        -c "SELECT DISTINCT \"imagePath\" FROM \"SiteMediaItem\" WHERE \"imagePath\" <> \$\$__link__\$\$ AND length(\"imagePath\") > 0" >/tmp/expected-media.txt
      sh /verify-media.sh /backup-media.tar.gz /tmp/expected-media.txt
    fi
  ' < "$dump"
printf 'Restore rehearsal elapsed: %ss\n' "$((SECONDS - started))"
