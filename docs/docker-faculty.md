# Faculty Ubuntu — Docker Compose (port 89)

Deploy NUCARE บนเซิร์ฟเวอร์คณะแบบโปรเจกต์แยก ไม่แตะ container อื่นของคณะ

## Architecture

```
Faculty HTTPS reverse proxy → 127.0.0.1:89 → nucare-client:3000
              └─ /api/* rewrite → nucare-server:5000 (Docker network)
                                   └─ nucare-db:5432 (internal network + named volume)
```

| รายการ | ค่า |
|---|---|
| Compose | `docker-compose.faculty.yml` |
| Project | `-p nucare` |
| พอร์ตที่ผู้ใช้เปิด | `443` ที่ reverse proxy |
| พอร์ต upstream บน host | `127.0.0.1:89 → 3000` (client เท่านั้น) |
| Backend / DB host ports | ไม่เปิด |
| Chat | AI chat ปิดไว้สำหรับ Faculty Compose พื้นฐาน เปิดผ่าน [AI override](../docker-compose.faculty.ai.yml) หลังคณะอนุมัติ |
| Email ช่วงแรก | `console` + `ALLOW_CONSOLE_EMAIL=true` ระบบรายงานอีเมลว่าไม่ได้ส่งและยังแจ้งเตือนในแอปได้ |

ชื่อ container / network / volume เริ่มต้นใช้คำนำหน้า `nucare` สำหรับ staging ใช้ `NUCARE_RESOURCE_PREFIX=nucare-staging` และทำตาม [เกณฑ์เปิด pilot](faculty-pilot.md)

API เก็บไฟล์ใน `/app/uploads` และส่งรูปผ่านโดเมนของแอป ไฟล์โปรไฟล์อยู่ใน `profiles/` แยกตามบัญชี รูปในอัลบั้มอยู่ใน `activity-photos/` แยกตามกิจกรรม และรูปแบนเนอร์ แกลเลอรี กิจกรรมหน้านิสิต และประกาศอยู่ใน `site-media/` แยกตามหมวดและเดือน ระบบสร้างชื่อจากหมวด รหัสไฟล์ และวันที่ตามชนิดสื่อ รูปที่เคยเก็บไว้ยังใช้ชื่อและลิงก์เดิม

Compose คณะใช้ volume ถาวรแยกสำหรับทั้งสามโฟลเดอร์ สำรองพร้อมฐานข้อมูลตาม [คู่มือสำรองและกู้คืน](faculty-backup-runbook.md)

## เลือก revision จาก GitHub

รอ workflow **CI** ผ่านสำหรับ commit SHA ที่จะใช้ โดย CI สร้าง Faculty Compose แยกจากระบบจริงและทดสอบการใช้ migration, API ผ่าน Next.js, login, refresh และ Secure cookie flags ด้วยบัญชีสังเคราะห์
บนเครื่องคณะให้ deploy SHA ที่ผ่านนี้กับ staging ก่อน แล้วใช้ SHA เดิมกับ production หลังตรวจผ่านโดเมนจริงของ staging

```bash
git fetch --tags origin
RELEASE_SHA='ใส่-commit-sha-ที่ผ่าน-CI'
git checkout --detach "$RELEASE_SHA"
git rev-parse HEAD
```

ก่อนอัปเกรดระบบที่มีข้อมูล ให้สำรองฐานข้อมูลและ media volume ตาม [คู่มือสำรอง](faculty-backup-runbook.md)
เก็บไฟล์ `.env.faculty` และ secret files บนเครื่องคณะ ใช้ค่าคนละชุดกับ staging และเก็บไฟล์ migration ทุกตัวที่มากับ commit

## 1) สร้างไฟล์ตั้งค่าบนเซิร์ฟเวอร์

```bash
cp .env.faculty.example .env.faculty
# ตั้ง NUCARE_PUBLIC_APP_ORIGIN เป็น HTTPS origin จริงของคณะ
```

อย่า commit `.env.faculty`

### เมื่อ SMTP ของคณะพร้อม

ตั้ง `NUCARE_EMAIL_PROVIDER=smtp`, `NUCARE_SMTP_HOST`, `NUCARE_SMTP_USER` และ `NUCARE_SMTP_PASSWORD_SECRET_FILE` ใน `.env.faculty` เก็บรหัสผ่านในไฟล์ secret แล้วใช้ Compose ทั้งสองไฟล์

```bash
./scripts/check-faculty-deploy.sh
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.smtp.yml up -d --build --wait
```

ใช้ไฟล์ Compose ทั้งสองเมื่อตรวจหรือสร้าง container ใหม่ในโหมด SMTP ทดสอบกับกล่องรับอีเมลสำหรับ pilot โดยเฉพาะ สถานะผู้ให้บริการรับอีเมลแสดงผลตอนส่งต่อเข้าระบบอีเมล

ตรวจด้วยบัญชี Admin ของ staging ว่าหน้านำเข้าดึงรายชื่อจากแหล่งที่ได้รับอนุมัติได้ก่อนเปิดใช้ฟีเจอร์

### Login ได้ 403 Invalid request origin

เปิดหน้าเว็บจาก `NUCARE_PUBLIC_APP_ORIGIN` ผ่าน reverse proxy หากกำหนด
`NUCARE_CLIENT_ORIGIN` เอง ให้รวม public origin และใช้ HTTPS ทุกค่า
เมื่อแก้ allowlist ให้ recreate server หากเปลี่ยน public origin ให้ rebuild client ด้วย

## 2) สร้าง Secret บนเซิร์ฟเวอร์

```bash
mkdir -p secrets/faculty
chmod 700 secrets/faculty
umask 077

# ใช้ hex กับฐานใหม่เพื่อให้ประกอบ DATABASE_URL ได้โดยไม่ต้อง percent-encode
openssl rand -hex 32 | tr -d '\n' > secrets/faculty/postgres_password.txt

# JWT อย่างน้อย 32 ตัวอักษร คนละค่า
openssl rand -base64 48 | tr -d '\n' > secrets/faculty/jwt_access_secret.txt
openssl rand -base64 48 | tr -d '\n' > secrets/faculty/jwt_refresh_secret.txt

# รหัสผ่านบัญชี Admin (adminnucare@gmail.com) — หนึ่งบรรทัด ไม่มีช่องว่างหัวท้าย
nano secrets/faculty/admin_seed_password.txt
```

### Database URL

อ่านรหัสผ่านจากไฟล์แล้วประกอบ URL (host ต้องเป็นชื่อ service `db` ใน Compose):

```bash
DB_PASS="$(tr -d '\r\n' < secrets/faculty/postgres_password.txt)"
printf 'postgresql://nucare:%s@db:5432/nucare?schema=public\n' "$DB_PASS" \
  > secrets/faculty/database_url.txt
unset DB_PASS
```

ถ้า password มีอักขระพิเศษใน URL ให้ URL-encode ก่อนใส่
ใช้รหัสผ่านเดิมสำหรับ volume ที่มี PostgreSQL อยู่แล้ว การเปลี่ยน secret file อย่างเดียวจะไม่เปลี่ยนรหัสของบัญชีในฐานที่สร้างไว้

หมายเหตุ: Prisma ต้องการ `DIRECT_URL` ด้วย — image server จะตั้งให้เท่ากับ `DATABASE_URL` อัตโนมัติเมื่อไม่ได้กำหนด (Postgres ใน Compose ไม่ต้องแยกไฟล์)

```bash
chmod 600 secrets/faculty/*
```

ไฟล์ที่ต้องมีและไม่ว่าง:

- `secrets/faculty/postgres_password.txt`
- `secrets/faculty/database_url.txt`
- `secrets/faculty/jwt_access_secret.txt`
- `secrets/faculty/jwt_refresh_secret.txt`
- `secrets/faculty/admin_seed_password.txt`

## 3) ตรวจก่อน Deploy

```bash
chmod +x scripts/check-faculty-deploy.sh
./scripts/check-faculty-deploy.sh
```

สคริปต์ตรวจ: compose config, secret ครบ/ไม่ว่าง, gitignore, และ (ถ้ามี) docker build แบบเบา

## 4) Deploy

รุ่นนี้เก็บไฟล์สื่อใน volume `site_media` หากอัปเกรดจากรุ่นที่เก็บไฟล์ใน container ให้สำรองรูปจาก container เดิมก่อน recreate แล้วกู้ไฟล์ลง volume ใหม่ตาม [คู่มือสำรอง](faculty-backup-runbook.md)

RAM จำกัด — build ทีละ service:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml build server
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml build client
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --wait --wait-timeout 180
```

## 5) สร้าง Admin ครั้งแรก (explicit — ไม่รันตอน start)

Seed **ไม่** รันอัตโนมัติเมื่อ container เริ่ม ต้องสั่งเองหลัง image มี `dist/seed/admin-seed.js`:

```bash
# สร้าง Admin ถ้ายังไม่มี (ถ้ามีแล้วจะไม่ทับรหัสผ่าน)
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec server npm run prisma:seed
```

ตรวจผลลัพธ์ใน log: ต้องเห็น `Created ADMIN adminnucare@gmail.com` หรือ `already exists`

ล็อกอินด้วยอีเมล `adminnucare@gmail.com` + รหัสใน `secrets/faculty/admin_seed_password.txt`

### เปลี่ยน / รีเซ็ตรหัส Admin โดยตั้งใจ

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec -e FORCE_ADMIN_SEED_PASSWORD=true server npm run prisma:seed
```

ข้อควรระวัง:
- ถ้าบัญชีมีอยู่แล้ว Seed จะ **ไม่เปลี่ยนรหัส** จนกว่าจะตั้ง `FORCE_ADMIN_SEED_PASSWORD=true`
- อย่ารัน Seed ซ้ำโดยไม่จำเป็นบน production DB
- Seed อ่าน `DATABASE_URL_FILE` + `ADMIN_SEED_PASSWORD_FILE` เอง ไม่ต้อง `export` ด้วยมือ
- ไม่ต้องใช้ `npx` / `tsx` ใน production image

## 6) ตรวจสุขภาพ / logs / restart

```bash
docker compose -p nucare ps
docker compose -p nucare logs --tail=100 db
docker compose -p nucare logs --tail=100 server
docker compose -p nucare logs --tail=100 client

curl -sS http://127.0.0.1:89/api/health
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:89/

# ตรวจจากเครือข่ายคณะผ่านโดเมนจริง
# curl -fsS https://nucare.example.org/api/health

# restart เฉพาะ NUCARE
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml restart server
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml restart client
```

ตรวจว่า container คณะอื่นยังรัน:

```bash
docker ps --format '{{.Names}}\t{{.Ports}}'
```

## 7) Backup ฐานข้อมูล

ขั้นตอนสำรอง กู้คืน และซ้อมกู้ใน container ที่แยกจากฐานใช้งานอยู่ใน [คู่มือสำรองและกู้คืน](faculty-backup-runbook.md)

```bash
umask 077
mkdir -p backups
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
  pg_dump -U nucare -d nucare -Fc > "backups/nucare-$(date +%Y%m%d-%H%M%S).dump"
```

ซ้อมกู้ dump ในฐานใหม่โดยไม่แตะ volume ที่ใช้งาน:

```bash
bash scripts/rehearse-faculty-restore.sh backups/nucare-YYYYMMDD-HHMMSS.dump
```

## 8) เปิดบริการผ่าน HTTPS

1. ให้ผู้ดูแลคณะตั้งโดเมน ใบรับรอง TLS และ reverse proxy ไปยัง `127.0.0.1:89` บนเครื่องเดียวกัน พร้อมเปลี่ยนเส้นทาง HTTP สาธารณะไป HTTPS หาก proxy อยู่คนละเครื่อง ให้ตั้ง bind address และ firewall เพื่อให้เฉพาะ proxy ติดต่อ upstream ได้
2. ตั้ง `NUCARE_PUBLIC_APP_ORIGIN` เป็น HTTPS origin จริง คง `NUCARE_AUTH_COOKIE_SECURE=true` และ `NUCARE_AUTH_COOKIE_ALLOW_INSECURE=false`
3. ให้ HTTPS proxy เขียนทับ `X-Forwarded-For` ด้วย IP ต้นทางที่เชื่อถือได้ เช่น `proxy_set_header X-Forwarded-For $remote_addr;` สำหรับ Nginx ที่รับคำขอโดยตรงจากผู้ใช้ Faculty Compose ใช้ `NUCARE_TRUST_PROXY_HOPS=1` และให้ Next ส่ง header นี้ถึง API ตรวจการแบ่งโควตา login จากอย่างน้อยสอง IP จริงก่อนเปิด pilot และให้ request body limit รองรับ `NUCARE_JSON_BODY_LIMIT` ซึ่งมีค่าเริ่มต้น 4 MB
4. สร้าง image ใหม่และตรวจสุขภาพ รวมถึงทดสอบ login กับ refresh ผ่าน HTTPS:
   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --build --wait
   ```

### HTTP สำหรับสาธิตด้วยข้อมูลจำลองบนเครื่องเดียวกัน

ตั้ง `NUCARE_PUBLIC_APP_ORIGIN=http://127.0.0.1:89` และใช้ bind address แบบ loopback
ตั้ง `NUCARE_AUTH_COOKIE_SECURE=false` กับ `NUCARE_AUTH_COOKIE_ALLOW_INSECURE=true` คู่กัน
หากเคยตั้ง `NUCARE_CLIENT_ORIGIN` ให้ปรับเป็น origin ที่ใช้สาธิตหรือเอาค่า override ออก

### เปิด AI chat เมื่อคณะอนุมัติ

สร้างไฟล์ `secrets/faculty/ai_api_key.txt` ด้วยสิทธิ์ `600` แล้วตั้ง `NUCARE_AI_API_KEY_SECRET_FILE` ให้ชี้ไปที่ไฟล์นี้ ตั้ง `NUCARE_STUDENT_AI_CHAT_ENABLED=true` เพื่อให้ preflight ตรวจ secret และใช้คำสั่งด้านล่างเพื่อเปิดบริการด้วย override หากใช้ SMTP อยู่ให้คง `-f docker-compose.faculty.smtp.yml` ในคำสั่งเดียวกัน

```bash
bash scripts/check-faculty-deploy.sh
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.ai.yml up -d --build --wait
```

ทดสอบแชททั้งโหมดอยากระบายและช่วยคิดก้าวถัดไปบน staging ด้วยข้อความสังเคราะห์ก่อนเปิดใช้ ถ้า KKU Gen ตอบ `401` ให้ตรวจสถานะ key และสิทธิ์เข้าถึง API ของบัญชีที่ออก key ผ่านช่องทางของผู้ให้บริการ ระบบจะคืน `503 CHAT_UNAVAILABLE` และเก็บข้อความไว้ในช่องพิมพ์เพื่อส่งใหม่

ข้อความทั่วไปและบริบทล่าสุดไม่เกินแปดข้อความในห้องจะส่งให้ผู้ให้บริการ AI เพื่อใช้ตอบ NUCare ไม่สร้างบันทึกข้อความข้ามห้องใหม่ งานล้างบันทึกเดิมยังใช้ระยะเก็บ 90 วัน ข้อความที่เข้ากฎช่วยเหลือด่วนจะได้รับคำตอบจากระบบพร้อมทางติดต่อคนจริงโดยไม่ส่งข้อความนั้นไปยังผู้ให้บริการ

ปิด AI chat โดยตั้ง `NUCARE_STUDENT_AI_CHAT_ENABLED=false` ในไฟล์ env แล้วรัน base Compose อีกครั้งพร้อม SMTP override ถ้ามี

## 9) Rollback เฉพาะ NUCARE

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml stop
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml rm -f
# เก็บ volume: ห้าม down -v ถ้ายังต้องการข้อมูล
# ห้ามแตะ train_nu_*, wp_*, nu_alumni_*, uptime-kuma
```

## หมายเหตุความปลอดภัย

- ห้ามใส่รหัสผ่าน / JWT / API key ใน `.env.faculty` หรือ Compose
- ห้ามเปิดพอร์ต 5432 / 5000 ออก host
- ห้ามเปิด seed ผู้ใช้ตัวอย่างบนเซิร์ฟเวอร์คณะ
- เอกสารนี้ไม่มี credential จริง
