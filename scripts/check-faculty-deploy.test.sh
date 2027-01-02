#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
while IFS= read -r key; do unset "$key"; done < <(compgen -e NUCARE_)
unset FIELD_ENCRYPTION_KEYS_FILE
scratch="$(mktemp -d ./.env.faculty.preflight-XXXXXX)"
prod="$scratch/.env.faculty"
stage="$scratch/.env.faculty.staging"
trap 'rm -f -- "$prod" "$stage" "$scratch"/{prod,stage}-{db,postgres,access,refresh,admin,fields,backup,oidc}.txt; rmdir "$scratch"' EXIT

write_config() {
  local target=$1 scope=$2 prefix=$3 origin=$4 port=$5 database=$6 database_user=$7
  cat > "$target" <<EOF
NUCARE_RESOURCE_PREFIX=$prefix
NUCARE_PUBLIC_APP_ORIGIN='$origin'
NUCARE_CLIENT_PORT=$port
NUCARE_POSTGRES_DB=$database
NUCARE_POSTGRES_USER=$database_user
NUCARE_POSTGRES_PASSWORD_SECRET_FILE='$scratch/$scope-postgres.txt'
NUCARE_DATABASE_URL_SECRET_FILE='$scratch/$scope-db.txt'
NUCARE_JWT_ACCESS_SECRET_FILE='$scratch/$scope-access.txt'
NUCARE_JWT_REFRESH_SECRET_FILE='$scratch/$scope-refresh.txt'
FIELD_ENCRYPTION_KEYS_FILE='$scratch/$scope-fields.txt'
NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE='$scratch/$scope-admin.txt'
NUCARE_BACKUP_PASSPHRASE_SECRET_FILE='$scratch/$scope-backup.txt'
EOF
}

write_config "$prod" prod nucare https://pilot.example.test 89 nucare nucare
write_stage() { write_config "$stage" stage nucare-staging "$@"; }
default_stage() { write_stage https://staging.example.test 189 nucare_stage nucare_stage; }
default_stage
for scope in prod stage; do
  for kind in postgres access refresh admin backup; do
    printf '%s-%s-synthetic-fixture\n' "$scope" "$kind" > "$scratch/$scope-$kind.txt"
  done
  node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))" > "$scratch/$scope-fields.txt"
done
printf '%s\n' 'postgresql://nucare:prod-postgres-synthetic-fixture@db:5432/nucare?schema=public' > "$scratch/prod-db.txt"
stage_url='postgresql://nucare_stage:stage-postgres-synthetic-fixture@db:5432/nucare_stage?schema=public'
printf '%s\n' "$stage_url" > "$scratch/stage-db.txt"

preflight() { ENV_FILE="$stage" FACULTY_PRODUCTION_ENV_FILE="$1" CHECK_FACULTY_BUILD=0 bash scripts/check-faculty-deploy.sh; }
reject() {
  local output expected=$1
  if output="$(preflight "${2:-$prod}" 2>&1)"; then
    printf 'Preflight accepted an invalid setting for %s\n' "$expected" >&2
    exit 1
  fi
  [[ "$output" == *"$expected"* ]]
  [[ "$output" != *"synthetic-fixture"* ]]
}

preflight "$prod" | grep -F 'staging is separate from the production config'
previous_field_key="$(<"$scratch/stage-fields.txt")"
cp -- "$scratch/prod-fields.txt" "$scratch/stage-fields.txt"
reject 'FIELD_ENCRYPTION_KEYS_FILE must be independent of production'
printf '%s\n' "$previous_field_key" > "$scratch/stage-fields.txt"
# ไฟล์สำรองต้องเข้ารหัสเสมอ จึงห้าม deploy เมื่อไม่มีรหัส
rm -- "$scratch/stage-backup.txt"
reject 'NUCARE_BACKUP_PASSPHRASE_SECRET_FILE file missing'
printf 'stage-backup-synthetic-fixture\n' > "$scratch/stage-backup.txt"
preflight "$scratch/absent.env" | grep -F 'checked local staging boundaries'
ENV_FILE="$prod" CHECK_FACULTY_BUILD=0 bash scripts/check-faculty-deploy.sh | grep -F 'PASSED: faculty deploy checks'

# SSO ต้องมีค่าครบก่อน deploy และไม่พิมพ์ค่า secret
default_stage
printf 'NUCARE_AUTH_LOGIN_MODE=sso\nNUCARE_OIDC_CLIENT_SECRET_FILE=%s\n' "'$scratch/stage-oidc.txt'" >> "$stage"
reject 'NUCARE_OIDC_ISSUER_URL must be an HTTPS URL'
reject 'NUCARE_OIDC_CLIENT_SECRET_FILE file missing'
printf 'NUCARE_OIDC_ISSUER_URL=https://sso.example.test\nNUCARE_OIDC_CLIENT_ID=nucare\n' >> "$stage"
printf 'stage-oidc-synthetic-fixture\n' > "$scratch/stage-oidc.txt"
preflight "$prod" | grep -F 'PASSED: faculty deploy checks'
default_stage

# ตัวรับ HTTPS ต้องรู้ว่า reverse proxy คือเครื่องไหน
printf 'NUCARE_TLS_ENABLED=true\n' >> "$stage"
reject 'NUCARE_TLS_PROXY_ADDRESS must be the IP address of the university reverse proxy'
printf 'NUCARE_TLS_PROXY_ADDRESS=192.0.2.10\n' >> "$stage"
preflight "$prod" | grep -F 'PASSED: faculty deploy checks'
default_stage

write_stage https://PILOT.example.test:443 189 nucare_stage nucare_stage
reject 'different public origin, client port, database and database user'
write_stage https://staging.example.test 89 nucare_stage nucare_stage
reject 'dedicated client port'
write_stage https://staging.example.test 189 nucare nucare_stage
reject 'different public origin, client port, database and database user'
default_stage

printf '%s\n' 'postgresql://nucare_stage:stage-postgres-synthetic-fixture@other.example.test:5432/nucare_stage' > "$scratch/stage-db.txt"
reject 'staging database URL must use the declared database and user on Compose db:5432'
reject 'staging database URL must use the declared database and user on Compose db:5432' "$scratch/absent.env"
printf '%s\n' "$stage_url" > "$scratch/stage-db.txt"

printf '%s\r\n' '  prod-access-synthetic-fixture  ' > "$scratch/stage-access.txt"
reject 'NUCARE_JWT_ACCESS_SECRET_FILE must be independent of production'
printf '%s\n' 'prod-refresh-synthetic-fixture' > "$scratch/stage-access.txt"
reject 'staging JWT secrets must be independent of both production JWT secrets'
printf '%s\n' 'stage-refresh-synthetic-fixture' > "$scratch/stage-access.txt"
reject 'staging access and refresh JWT secrets must be different'
printf '%s\n' 'stage-access-synthetic-fixture' > "$scratch/stage-access.txt"
preflight "$prod" | grep -F 'staging is separate from the production config'
rm -f -- "$scratch/prod-access.txt"
preflight "$prod" | grep -F '1 production secret contents could not be compared'
printf '%s\n' 'Faculty preflight accepts isolated staging and rejects overlapping production settings'
