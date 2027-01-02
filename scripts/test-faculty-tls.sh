#!/usr/bin/env bash
# ทดสอบตัวรับ HTTPS ของ Compose คณะกับเว็บจำลอง ไม่ build ระบบจริงและไม่แตะระบบที่เปิดอยู่
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
while IFS= read -r name; do unset "$name"; done < <(compgen -e NUCARE_)

fixture="$(mktemp -d ./.env.faculty.tls-XXXXXX)"
project="nucare-tls-$(openssl rand -hex 6)"
origin=https://nucare.example.test
compose=(docker compose -p "$project" --project-directory . --env-file "$fixture/compose.env" -f "$fixture/stub.yml" -f docker-compose.faculty.tls.yml)
cleanup() {
  local result=$?
  [[ "$result" -eq 0 ]] || "${compose[@]}" logs --tail=40 || true
  "${compose[@]}" down --volumes --timeout 5 >/dev/null 2>&1 || result=1
  rm -rf -- "$fixture"
  exit "$result"
}
trap cleanup EXIT

bash scripts/create-faculty-tls-certificate.sh "$origin" "$fixture/cert.pem" "$fixture/key.pem"
before="$(openssl x509 -in "$fixture/cert.pem" -noout -fingerprint)"
bash scripts/create-faculty-tls-certificate.sh "$origin" "$fixture/cert.pem" "$fixture/key.pem"
[[ "$before" == "$(openssl x509 -in "$fixture/cert.pem" -noout -fingerprint)" ]]

write_env() {
  cat > "$fixture/compose.env" <<EOF
NUCARE_RESOURCE_PREFIX=$project
NUCARE_PUBLIC_APP_ORIGIN=$origin
NUCARE_CLIENT_BIND_ADDRESS=127.0.0.1
NUCARE_CLIENT_PORT=0
NUCARE_TLS_PROXY_ADDRESS=$1
NUCARE_TLS_CERTIFICATE_FILE=$fixture/cert.pem
NUCARE_TLS_KEY_FILE=$fixture/key.pem
EOF
}
# เว็บจำลองตอบหัวข้อที่ได้รับ และประกาศพอร์ตไว้เพื่อดูว่า overlay ปิดพอร์ตตรงของ client จริง
cat > "$fixture/stub.yml" <<'EOF'
services:
  client:
    image: node:22-alpine
    command: ["node", "-e", "require('http').createServer((q,r)=>r.end(JSON.stringify({url:q.url,...q.headers}))).listen(3000)"]
    networks: [edge]
    ports: ["127.0.0.1:0:3000"]
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000').then(()=>process.exit(0),()=>process.exit(1))"]
      interval: 2s
      retries: 20
networks:
  edge:
EOF

write_env 192.0.2.1
"${compose[@]}" up --detach --wait --wait-timeout 90
[[ -z "$(docker port "$("${compose[@]}" ps -q client)")" ]]
port() { "${compose[@]}" port tls 8443 | tr -d '\r' | sed 's/.*://'; }
field() { node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(String(d[process.argv[1]]))' "$1"; }
ask() { curl -kfsS -m 10 -H 'Host: 10.0.0.1:89' -H 'X-Forwarded-For: 198.51.100.7' "https://127.0.0.1:$(port)/student?a=1"; }

reply="$(ask)"
[[ "$(field host <<< "$reply")" == nucare.example.test ]]
[[ "$(field x-forwarded-proto <<< "$reply")" == https ]]
[[ "$(field url <<< "$reply")" == "/student?a=1" ]]
[[ "$(field x-forwarded-for <<< "$reply")" != *198.51.100.7* ]]
echo "PASS Faculty TLS: HTTPS ผ่าน ชื่อโดเมนถูก และปลอม IP ไม่ได้"

plain="$(curl -sS -m 10 -o /dev/null -w '%{http_code} %{redirect_url}' "http://127.0.0.1:$(port)/student?a=1")"
[[ "$plain" == "301 $origin/student?a=1" ]]
large="$(head -c 6000000 /dev/zero | curl -ksS -m 20 -o /dev/null -w '%{http_code}' --data-binary @- "https://127.0.0.1:$(port)/")"
[[ "$large" == 413 ]]
echo "PASS Faculty TLS: http:// พาไปโดเมนจริง และไฟล์ใหญ่เกินถูกปฏิเสธ"

"${compose[@]}" up --detach --force-recreate --no-deps --wait client
sleep 11
ask >/dev/null
echo "PASS Faculty TLS: สร้าง client ใหม่แล้วยังต่อได้"

write_env 0.0.0.0/0
"${compose[@]}" up --detach --wait --wait-timeout 90
[[ "$(ask | field x-forwarded-for)" == 198.51.100.7 ]]
echo "PASS Faculty TLS: ใช้ IP ผู้ใช้จาก reverse proxy ที่เชื่อถือ"
