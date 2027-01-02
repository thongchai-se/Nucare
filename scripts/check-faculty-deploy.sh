#!/usr/bin/env bash
# ตรวจความพร้อมก่อน Deploy NUCARE บนเซิร์ฟเวอร์คณะ
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${ENV_FILE:-.env.faculty}"
PRODUCTION_ENV_FILE="${FACULTY_PRODUCTION_ENV_FILE:-.env.faculty}"
COMPOSE_FILE="docker-compose.faculty.yml"
FAILED=0

ok() { printf 'OK  %s\n' "$1"; }
bad() { printf 'ERR %s\n' "$1"; FAILED=1; }

echo "== NUCARE faculty pre-deploy checks =="

if [[ ! -f "$COMPOSE_FILE" ]]; then
  bad "missing $COMPOSE_FILE"
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  bad "missing $ENV_FILE (copy from .env.faculty.example)"
  exit 1
fi
ok "found $ENV_FILE"

if ! command -v docker >/dev/null 2>&1; then
  bad "docker not found on PATH"
  exit 1
fi

# ใช้ parser และลำดับ precedence เดียวกับ Compose โดยไม่รันไฟล์ env เป็น shell
resolve_env() {
  docker compose --env-file "$1" -f "$COMPOSE_FILE" config --environment 2>/dev/null
}
if ! resolved_env="$(resolve_env "$ENV_FILE")"; then
  bad "could not resolve Compose variables from $ENV_FILE"
  exit 1
fi
while IFS= read -r entry; do
  key="${entry%%=*}"
  if [[ "$entry" == *=* && ( "$key" =~ ^NUCARE_[A-Z0-9_]+$ || "$key" == FIELD_ENCRYPTION_KEYS_FILE ) ]]; then
    printf -v "$key" '%s' "${entry#*=}"
  fi
done <<< "${resolved_env//$'\r'/}"
unset resolved_env entry key

echo "-- compose config --"
PROJECT_NAME="${NUCARE_RESOURCE_PREFIX:-nucare}"
COMPOSE_ARGS=(-f "$COMPOSE_FILE")
if [[ "${NUCARE_EMAIL_PROVIDER:-console}" == "smtp" ]]; then
  COMPOSE_ARGS+=(-f docker-compose.faculty.smtp.yml)
fi
if [[ "${NUCARE_STUDENT_AI_CHAT_ENABLED:-false}" == "true" ]]; then
  COMPOSE_ARGS+=(-f docker-compose.faculty.ai.yml)
fi
case "${NUCARE_TLS_ENABLED:-false}" in
  false) ;;
  true)
    COMPOSE_ARGS+=(-f docker-compose.faculty.tls.yml)
    if [[ ! "${NUCARE_TLS_PROXY_ADDRESS:-}" =~ ^[0-9a-fA-F.:]+(/[0-9]{1,3})?$ ]]; then
      bad "NUCARE_TLS_PROXY_ADDRESS must be the IP address of the university reverse proxy"
    fi
    if [[ "${NUCARE_PUBLIC_APP_ORIGIN:-}" != https://* ]]; then
      bad "NUCARE_TLS_ENABLED requires an HTTPS NUCARE_PUBLIC_APP_ORIGIN"
    fi
    ;;
  *) bad "NUCARE_TLS_ENABLED must be true or false" ;;
esac
LOGIN_MODE="${NUCARE_AUTH_LOGIN_MODE:-password}"
case "$LOGIN_MODE" in
  password) ;;
  both|sso) COMPOSE_ARGS+=(-f docker-compose.faculty.sso.yml) ;;
  *) bad "NUCARE_AUTH_LOGIN_MODE must be password, both or sso" ;;
esac
if docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" config --quiet; then
  ok "docker compose config is valid"
else
  bad "docker compose config failed"
fi

echo "-- secret files --"
FIELD_ENCRYPTION_KEYS_FILE="${FIELD_ENCRYPTION_KEYS_FILE:-./secrets/field_encryption_keys.txt}"
NUCARE_BACKUP_PASSPHRASE_SECRET_FILE="${NUCARE_BACKUP_PASSPHRASE_SECRET_FILE:-./secrets/backup_passphrase.txt}"
SECRET_VARS=(
  NUCARE_POSTGRES_PASSWORD_SECRET_FILE
  NUCARE_DATABASE_URL_SECRET_FILE
  NUCARE_JWT_ACCESS_SECRET_FILE
  NUCARE_JWT_REFRESH_SECRET_FILE
  FIELD_ENCRYPTION_KEYS_FILE
  NUCARE_BACKUP_PASSPHRASE_SECRET_FILE
)

if [[ "${NUCARE_STUDENT_AI_CHAT_ENABLED:-false}" == "true" ]]; then
  SECRET_VARS+=(NUCARE_AI_API_KEY_SECRET_FILE)
fi

if [[ "${NUCARE_EMAIL_PROVIDER:-console}" == "smtp" ]]; then
  SECRET_VARS+=(NUCARE_SMTP_PASSWORD_SECRET_FILE)
fi

if [[ "$LOGIN_MODE" == both || "$LOGIN_MODE" == sso ]]; then
  NUCARE_OIDC_CLIENT_SECRET_FILE="${NUCARE_OIDC_CLIENT_SECRET_FILE:-./secrets/oidc_client_secret.txt}"
  SECRET_VARS+=(NUCARE_OIDC_CLIENT_SECRET_FILE)
  if [[ "${NUCARE_OIDC_ISSUER_URL:-}" != https://* ]]; then
    bad "NUCARE_OIDC_ISSUER_URL must be an HTTPS URL"
  fi
  if [[ -z "${NUCARE_OIDC_CLIENT_ID:-}" ]]; then
    bad "NUCARE_OIDC_CLIENT_ID is not set in $ENV_FILE"
  fi
fi

for var_name in "${SECRET_VARS[@]}"; do
  file_path="${!var_name:-}"
  if [[ -z "$file_path" ]]; then
    bad "$var_name is not set in $ENV_FILE"
    continue
  fi
  if [[ ! -f "$file_path" ]]; then
    bad "$var_name file missing: $file_path"
    continue
  fi
  if [[ ! -s "$file_path" ]]; then
    bad "$var_name file is empty: $file_path"
    continue
  fi
  # ตรวจว่ามีเนื้อหาที่ไม่ใช่แต่ whitespace
  if ! grep -Eq '[[:graph:]]' "$file_path"; then
    bad "$var_name file has no printable content: $file_path"
    continue
  fi
  ok "$var_name exists and is non-empty"
done

ADMIN_SEED_FILE="${NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE:-./secrets/admin_seed_password.txt}"
if [[ ! -f "$ADMIN_SEED_FILE" ]]; then
  bad "missing $ADMIN_SEED_FILE (required by docker-compose.faculty.yml)"
elif [[ ! -s "$ADMIN_SEED_FILE" ]] || ! grep -Eq '[[:graph:]]' "$ADMIN_SEED_FILE"; then
  bad "$ADMIN_SEED_FILE is empty"
else
  ok "admin_seed_password.txt exists and is non-empty"
fi

# เทียบค่าจริงหลังตัด whitespace โดยไม่พิมพ์รหัสผ่านหรือ URL ที่มีรหัสผ่าน
read_secret() {
  local value
  value="$(<"$1")"
  value="${value#"${value%%[![:space:]]*}"}"
  printf '%s' "${value%"${value##*[![:space:]]}"}"
}

same_secret() {
  [[ -n "$1" && -n "$2" ]] && {
    [[ "$1" == "$2" || "$1" -ef "$2" ]] ||
    [[ -r "$1" && -r "$2" && "$(read_secret "$1")" == "$(read_secret "$2")" ]];
  }
}

check_staging_isolation() {
  local port="${NUCARE_CLIENT_PORT:-89}" origin="${NUCARE_PUBLIC_APP_ORIGIN:-}"
  local database="${NUCARE_POSTGRES_DB:-}" user="${NUCARE_POSTGRES_USER:-}" database_url
  local resolved entry key stage_secret prod_secret
  local unreadable=0
  local -A production=()

  if [[ "$PROJECT_NAME" != "nucare-staging" || ! "$port" =~ ^[1-9][0-9]{0,4}$ || "$port" == 89 ]] || (( port > 65535 )); then
    bad "staging must use nucare-staging and a dedicated client port"
  fi
  if [[ ! "$origin" =~ ^https://[^/?#@[:space:]]+$ ]]; then
    bad "staging public origin must be HTTPS without a path"
  fi
  if [[ -z "${NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE:-}" ]]; then
    bad "staging must explicitly set its admin seed secret file"
  fi
  if same_secret "${NUCARE_JWT_ACCESS_SECRET_FILE:-}" "${NUCARE_JWT_REFRESH_SECRET_FILE:-}"; then
    bad "staging access and refresh JWT secrets must be different"
  fi

  if [[ "$database" =~ ^[A-Za-z0-9_]+$ && "$user" =~ ^[A-Za-z0-9_]+$ && -r "${NUCARE_DATABASE_URL_SECRET_FILE:-}" ]]; then
    database_url="$(read_secret "$NUCARE_DATABASE_URL_SECRET_FILE")"
    if [[ ! "$database_url" =~ ^postgres(ql)?://$user:[^@[:space:]]+@db:5432/$database(\?schema=public)?$ ]]; then
      bad "staging database URL must use the declared database and user on Compose db:5432"
    fi
  else
    bad "staging requires a readable database URL file and simple database and role names"
  fi

  if [[ ! -f "$PRODUCTION_ENV_FILE" ]]; then
    ok "production config is absent on this host; checked local staging boundaries"
    return
  fi
  if ! resolved="$(resolve_env "$PRODUCTION_ENV_FILE")"; then
    bad "could not compare staging with the production config"
    return
  fi
  while IFS= read -r entry; do
    key="${entry%%=*}"
    if [[ "$entry" == *=* && ( "$key" =~ ^NUCARE_[A-Z0-9_]+$ || "$key" == FIELD_ENCRYPTION_KEYS_FILE ) ]]; then
      production["$key"]="${entry#*=}"
    fi
  done <<< "${resolved//$'\r'/}"

  local prod_origin="${production[NUCARE_PUBLIC_APP_ORIGIN]:-}"
  origin="${origin,,}"
  prod_origin="${prod_origin,,}"
  prod_origin="${prod_origin%/}"
  if [[ "${origin%:443}" == "${prod_origin%:443}" || "$port" == "${production[NUCARE_CLIENT_PORT]:-89}" ||
        "$database" == "${production[NUCARE_POSTGRES_DB]:-}" || "$user" == "${production[NUCARE_POSTGRES_USER]:-}" ]]; then
    bad "staging must have a different public origin, client port, database and database user from production"
  fi

  for key in "${SECRET_VARS[@]}" NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE; do
    stage_secret="${!key:-}"
    prod_secret="${production[$key]:-}"
    if [[ "$key" == NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE ]]; then
      prod_secret="${prod_secret:-./secrets/admin_seed_password.txt}"
    elif [[ "$key" == FIELD_ENCRYPTION_KEYS_FILE ]]; then
      prod_secret="${prod_secret:-./secrets/field_encryption_keys.txt}"
    elif [[ "$key" == NUCARE_BACKUP_PASSPHRASE_SECRET_FILE ]]; then
      prod_secret="${prod_secret:-./secrets/backup_passphrase.txt}"
    fi
    if same_secret "$stage_secret" "$prod_secret"; then
      bad "$key must be independent of production"
    fi
    if [[ -n "$stage_secret" && -n "$prod_secret" && ! -r "$prod_secret" ]]; then
      unreadable=$((unreadable + 1))
    fi
  done
  if same_secret "${NUCARE_JWT_ACCESS_SECRET_FILE:-}" "${production[NUCARE_JWT_REFRESH_SECRET_FILE]:-}" ||
     same_secret "${NUCARE_JWT_REFRESH_SECRET_FILE:-}" "${production[NUCARE_JWT_ACCESS_SECRET_FILE]:-}"; then
    bad "staging JWT secrets must be independent of both production JWT secrets"
  fi
  if [[ "$FAILED" == 0 ]]; then
    if (( unreadable > 0 )); then
      ok "staging settings and secret paths differ; $unreadable production secret contents could not be compared"
    else
      ok "staging is separate from the production config"
    fi
  fi
}

if [[ "${ENV_FILE##*/}" == .env.faculty.staging || "$PROJECT_NAME" == nucare-staging ]]; then
  echo "-- staging isolation --"
  check_staging_isolation
fi

echo "-- gitignore --"
if [[ -f .gitignore ]]; then
  if grep -Eq '^\.env\.faculty$|^\.env\.\*$' .gitignore || grep -Eq '^\.env\.\*' .gitignore; then
    ok ".env.faculty covered by gitignore"
  else
    bad ".env.faculty does not appear ignored"
  fi
  if grep -Eq '^secrets/|^secrets/\*' .gitignore; then
    ok "secrets/ covered by gitignore"
  else
    bad "secrets/ does not appear ignored"
  fi
  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    if git check-ignore -q .env.faculty 2>/dev/null || [[ ! -f .env.faculty ]]; then
      ok "git check-ignore accepts .env.faculty pattern"
    else
      bad ".env.faculty is tracked/not ignored"
    fi
    if git check-ignore -q secrets/faculty/postgres_password.txt 2>/dev/null; then
      ok "git ignores secrets/faculty/*"
    else
      bad "secrets/faculty files are not ignored"
    fi
  fi
else
  bad "missing .gitignore"
fi

echo "-- build readiness --"
if [[ ! -f server/Dockerfile ]]; then
  bad "missing server/Dockerfile"
else
  ok "server/Dockerfile present"
fi
if [[ ! -f client/Dockerfile ]]; then
  bad "missing client/Dockerfile"
else
  ok "client/Dockerfile present"
fi
if [[ ! -d server/prisma/migrations ]]; then
  bad "missing server/prisma/migrations"
else
  ok "prisma migrations present"
fi

if [[ "$FAILED" == 0 && "${CHECK_FACULTY_BUILD:-0}" == 1 ]]; then
  echo "-- optional image build (CHECK_FACULTY_BUILD=1) --"
  docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" build backup
  docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" build server
  docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" build client
  ok "backup, server and client images built"
else
  ok "skip image build (set CHECK_FACULTY_BUILD=1 to enable)"
fi

if [[ "$FAILED" -ne 0 ]]; then
  echo "== FAILED: fix errors above before deploy =="
  exit 1
fi

echo "== PASSED: faculty deploy checks =="
