# Faculty Ubuntu — Docker Compose (port 89)

Deploy NUCARE บนเซิร์ฟเวอร์คณะแบบโปรเจกต์แยก ไม่แตะ container อื่นของคณะ

## Architecture

```
Faculty HTTPS reverse proxy → 127.0.0.1:89 → nucare-client:3000
  (proxy คนละเครื่อง: HTTPS → :89 → nucare-tls:8443 → nucare-client:3000)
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
| Chat | AI chat ปิดไว้สำหรับ Faculty Compose พื้นฐาน เปิดจากหน้า Admin → ตั้งค่าระบบ → แชท AI หลังคณะอนุมัติ |
| อีเมล | ยังไม่ส่งจนกว่าจะตั้ง SMTP การแจ้งเตือนในแอปยังทำงาน |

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

## ติดตั้งแบบย่อ (ครั้งแรก)

เครื่องต้องมี Docker Engine พร้อม Compose v2, Git และ OpenSSL แทน `https://โดเมนจริง` ด้วยโดเมนที่คณะให้

```bash
bash scripts/setup-faculty-server.sh https://โดเมนจริง
bash scripts/deploy-faculty.sh
```

1. สคริปต์แรกสร้าง `.env.faculty` และรหัสลับแบบสุ่มใน `secrets/faculty/` ไม่เขียนทับไฟล์เดิม
2. สคริปต์ที่สองตรวจค่า build และเปิดระบบ เซิร์ฟเวอร์สร้างบัญชี Admin กับแบบประเมิน GHQ-28 เองเมื่อฐานข้อมูลยังไม่มีผู้ดูแล
3. ตั้ง HTTPS reverse proxy จาก [ตัวอย่าง Nginx](../deploy/nginx/nucare.conf.example) แล้วเปิด `https://โดเมนจริง/api/health`
4. สำรอง `secrets/faculty/field_encryption_keys.txt` ไว้นอกเครื่อง ถ้าไฟล์นี้หายจะอ่านข้อความสุขภาพที่เข้ารหัสไม่ได้

ล็อกอินครั้งแรกด้วย `adminnucare@gmail.com` และรหัสใน `secrets/faculty/admin_seed_password.txt`

อัปเดตครั้งต่อไปใช้ `bash scripts/deploy-faculty.sh` สคริปต์สำรองข้อมูลก่อน และหยุดถ้าสำรองไม่สำเร็จ

ระบบเริ่มด้วยอีเมลหรือรหัสนักศึกษากับรหัสผ่าน ตั้งค่า KKU SSO อีเมล และ key ของแชท AI ได้ที่หน้า Admin → ตั้งค่าระบบ โดยไม่ต้อง deploy ใหม่ ค่าที่ตั้งจากหน้าเว็บใช้แทนค่าใน `.env.faculty`

### อัปเดตจากรุ่นที่ยังไม่มี service `backup` (ทำครั้งเดียว)

รุ่นเดิมเปิดผ่าน HTTP และไม่มี `backup` กับกุญแจเข้ารหัสข้อความสุขภาพ รุ่นนี้จะไม่เปิดถ้าใช้ `.env.faculty` เดิมโดยไม่แก้ ให้ลองกับ staging ก่อน แล้วทำตามลำดับนี้

1. สำรองฐานข้อมูลเดิมก่อนดึงโค้ดใหม่ และคัดลอกไฟล์ออกนอกเครื่อง

   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
     sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > ~/nucare-before-upgrade.dump
   test -s ~/nucare-before-upgrade.dump && chmod 600 ~/nucare-before-upgrade.dump && ls -lh ~/nucare-before-upgrade.dump
   ```

   ตรวจว่าไม่มีเคสส่งต่อซ้ำ เพราะรุ่นใหม่ห้ามซ้ำและ migration จะหยุดถ้าพบ คำสั่งนี้อ่านอย่างเดียว ผลต้องเป็น `0`

   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
     sh -c 'psql -tA -U "$POSTGRES_USER" "$POSTGRES_DB"' <<'SQL'
   SELECT count(*) FROM (SELECT 1 FROM "CaseReferral" WHERE "sourceType" = 'ConsultationRequest'
     AND "sourceId" IS NOT NULL GROUP BY "sourceId", "target" HAVING count(*) > 1) AS duplicated;
   SQL
   ```

   ถ้าไม่ใช่ `0` ให้หยุดและยังไม่อัปเดต

   คัดลอกรูปที่เคยอัปโหลดออกมาด้วย รุ่นถึงวันที่ 21 พฤศจิกายน 2569 เก็บรูปไว้ใน container ซึ่งจะถูกลบตอนอัปเดต

   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
     cp server:/app/uploads/. ~/nucare-uploads-before-upgrade
   ls ~/nucare-uploads-before-upgrade
   ```

   ถ้าขึ้นว่าไม่พบ `/app/uploads` แปลว่ายังไม่เคยอัปโหลดรูป ให้ข้ามได้

2. เตรียมโดเมน HTTPS ที่ reverse proxy ส่งต่อมายังพอร์ต `89` ถ้า proxy อยู่คนละเครื่อง ให้เพิ่มค่าตาม [เมื่อ reverse proxy อยู่คนละเครื่อง](#เมื่อ-reverse-proxy-อยู่คนละเครื่อง) ในข้อ 3 ด้วย การเข้าด้วย `http://<IP>:89` จากเครื่องอื่นใช้ไม่ได้แล้ว
3. ดึง commit ที่ผ่าน CI แล้วแก้ `.env.faculty`

   ```text
   NUCARE_PUBLIC_APP_ORIGIN=https://<โดเมนจริง>
   NUCARE_CLIENT_ORIGIN=https://<โดเมนจริง>
   NUCARE_CLIENT_BIND_ADDRESS=127.0.0.1
   NUCARE_TRUST_PROXY_HOPS=1
   NUCARE_AUTH_COOKIE_SECURE=true
   NUCARE_AUTH_COOKIE_ALLOW_INSECURE=false
   FIELD_ENCRYPTION_KEYS_FILE=./secrets/faculty/field_encryption_keys.txt
   NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE=./secrets/faculty/admin_seed_password.txt
   NUCARE_BACKUP_PASSPHRASE_SECRET_FILE=./secrets/faculty/backup_passphrase.txt
   ```

   แก้บรรทัดเดิมที่ชื่อซ้ำ ไม่ใช่เพิ่มอีกบรรทัด ห้ามเหลือที่อยู่ `http://` ใน `NUCARE_CLIENT_ORIGIN` เพราะระบบจะไม่เปิด และใช้รหัสผ่านฐานข้อมูลกับ JWT ชุดเดิม

   แชต AI ปิดอยู่เป็นค่าเริ่มต้นในรุ่นนี้ เมื่อได้ key แล้วให้ใส่ที่หน้า Admin → ตั้งค่าระบบ → แชท AI

4. สร้างกุญแจเข้ารหัสข้อมูลสุขภาพและรหัสไฟล์สำรองครั้งเดียว ถ้ามีไฟล์อยู่แล้วให้ใช้ไฟล์เดิม แล้วเก็บสำเนาทั้งสองไฟล์ไว้นอกเครื่อง

   ```bash
   (umask 077; set -o noclobber; printf 'k1:%s\n' "$(openssl rand -base64 32)" > secrets/faculty/field_encryption_keys.txt)
   (umask 077; set -o noclobber; openssl rand -hex 32 > secrets/faculty/backup_passphrase.txt)
   sudo chown 1000:1000 secrets/faculty/*.txt
   ```

   ถ้าบัญชีบนเครื่องไม่มี `sudo` ให้ใช้คำสั่งนี้แทน เจ้าของไฟล์ยังเป็นบัญชีที่ deploy และ container อ่านได้ผ่าน group 1000

   ```bash
   docker run --rm -e OWNER="$(id -u)" -v "$PWD/secrets/faculty:/s" alpine:3.20 \
     sh -c 'chown "$OWNER:1000" /s/*.txt && chmod 640 /s/*.txt'
   ```

5. เปิด `backup` ก่อน เพราะสคริปต์ deploy จะหยุดถ้าพบฐานเดิมแต่ไม่มีตัวสำรอง คำสั่งนี้ใช้ volume ฐานข้อมูลเดิม ห้ามใช้ `down -v`

   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --wait db backup
   ```

   ใส่รูปเดิมกลับและให้ระบบรุ่นใหม่เขียนไฟล์ได้ ทำขั้นนี้แม้ไม่มีรูปเดิม เพราะรุ่นใหม่ไม่ได้รันเป็น root แล้ว

   ```bash
   mkdir -p ~/nucare-uploads-before-upgrade
   docker run --rm -v nucare_site_media:/site-media -v nucare_profiles:/profiles -v nucare_activity_photos:/activity-photos \
     -v ~/nucare-uploads-before-upgrade:/old:ro alpine:3.20 sh -c '
       for d in site-media profiles activity-photos; do
         [ ! -d "/old/$d" ] || cp -R "/old/$d/." "/$d/"
       done
       chown -R 1000:1000 /site-media /profiles /activity-photos
       ls /site-media | wc -l'
   ```

   ตัวเลขที่แสดงคือจำนวนรายการในโฟลเดอร์รูปของเว็บ จากนั้นอัปเดตระบบ แล้วเปิดหน้าแรกตรวจว่ารูปเดิมขึ้นครบ

   ```bash
   bash scripts/deploy-faculty.sh
   ```

6. ตรวจว่าข้อมูลสุขภาพเดิมเข้ารหัสครบ สคริปต์ deploy เข้ารหัสคะแนน คำตอบ และข้อความจากรุ่นเดิมให้แล้ว

   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec server \
     node dist/lib/field-encryption-backfill.js --dry-run
   ```

   ทุกบรรทัดต้องเป็น `candidates=0` ถ้าไม่ใช่ ให้รันคำสั่งเดิมโดยเอา `--dry-run` ออก

ขั้นตอนที่ 1 ถึง 5 ด้านล่างใช้เมื่อต้องการตั้งค่าเองทีละขั้น

## 1) สร้างไฟล์ตั้งค่าบนเซิร์ฟเวอร์

```bash
cp .env.faculty.example .env.faculty
# ตั้ง NUCARE_PUBLIC_APP_ORIGIN เป็น HTTPS origin จริงของคณะ
# เปลี่ยน path ของ secret ทุกตัวจาก ./secrets/ เป็น ./secrets/faculty/
```

อย่า commit `.env.faculty`

### เปิดใช้อีเมลมหาวิทยาลัย

ตั้งจากหน้า Admin → ตั้งค่าระบบ → อีเมล ได้ทันที ขั้นตอนด้านล่างใช้เมื่อต้องการเก็บค่าไว้ในไฟล์ของเซิร์ฟเวอร์

กรอก `NUCARE_SMTP_HOST`, `NUCARE_SMTP_USER`, `NUCARE_SMTP_PORT`, `NUCARE_SMTP_SECURE` และ `NUCARE_SMTP_FROM` ตามค่าที่มหาวิทยาลัยให้ใน `.env.faculty` แล้วเก็บรหัสผ่านใน `./secrets/smtp_password.txt` ด้วยสิทธิ์ `600`

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.smtp.yml up -d --build --wait
```

ใช้ SMTP overlay ทุกครั้งที่สร้าง container ใหม่ และทดสอบส่งไปยังกล่องรับอีเมลสำหรับ pilot

เมื่อตั้ง SMTP แล้ว การเปิดรอบแบบประเมินจะส่งอีเมลถึงนักศึกษาทุกคนในกลุ่มเป้าหมาย ถ้าต้องการแจ้งในแอปอย่างเดียว ให้ตั้ง `NUCARE_EMAIL_NOTIFY_ON_WAVE_OPEN=false` ใน `.env.faculty`

### เปิดใช้ KKU SSO

ตั้งจากหน้า Admin → ตั้งค่าระบบ → การเข้าสู่ระบบ ได้ทันที การตั้ง client ใน Console ของ KKU OAuth ยังทำตามหัวข้อนี้ ส่วนค่าใน `.env.faculty` ใช้เมื่อต้องการเก็บไว้ในไฟล์ของเซิร์ฟเวอร์

ระบบใช้ [KKU OAuth](https://oauth.kku.ac.th/docs) ซึ่งเป็น OpenID Connect ให้ผู้ดูแลโครงการของคณะสร้าง client ในหน้า Console ของ KKU OAuth แล้วตั้งค่าดังนี้

- **Redirect URI:** ใช้ origin เดียวกับ `NUCARE_PUBLIC_APP_ORIGIN` ต้องเป็น HTTPS และตรงทุกตัวอักษร

  ```text
  https://<โดเมนของระบบ>/api/auth/sso/callback
  ```

- **Scopes:** `openid`, `email`, `profile` และ `kku.account` ตั้งเป็น mandatory ทุกตัว ระบบใช้ `kku.account` จับคู่ด้วยรหัสนักศึกษาหรือรหัสบุคลากร
- **Require PKCE:** เปิดไว้
- **Allowed IPs:** ถ้าจำกัด ให้ใส่ IP ขาออกของเซิร์ฟเวอร์ และเซิร์ฟเวอร์ต้องต่อออกไปที่ `https://oauth.kku.ac.th` ได้

`.env.faculty.example` มีค่าของ KKU ครบแล้ว ถ้าใช้ `.env.faculty` เดิม ให้แก้บรรทัดเหล่านี้

```text
NUCARE_OIDC_ISSUER_URL=https://oauth.kku.ac.th
NUCARE_OIDC_SCOPES=openid email profile kku.account
NUCARE_OIDC_STUDENT_ID_CLAIM=kku_cn
NUCARE_OIDC_EMPLOYEE_ID_CLAIM=kku_cn
```

หากกำหนด `NUCARE_CLIENT_ORIGIN` หลายค่า ระบบใช้ค่าแรกสร้าง Callback URL

1. เก็บ Client secret ใน `./secrets/oidc_client_secret.txt` ด้วยสิทธิ์ `600` แล้วชี้ `NUCARE_OIDC_CLIENT_SECRET_FILE` ไปที่ไฟล์นี้
2. กรอก `NUCARE_OIDC_CLIENT_ID` ใน `.env.faculty` แล้วตั้ง `NUCARE_AUTH_LOGIN_MODE=both`
3. รัน `bash scripts/check-faculty-deploy.sh` แล้ว deploy ด้วย `bash scripts/deploy-faculty.sh` สคริปต์เลือก SSO และ SMTP overlay จากไฟล์ env ให้เอง
4. สร้างผู้ดูแลระบบที่ใช้อีเมล KKU จริงอย่างน้อยหนึ่งคนในหน้าจัดการบุคลากร เพราะบัญชี `adminnucare@gmail.com` เข้าด้วย SSO ไม่ได้
5. ทดสอบบัญชีนักศึกษา บุคลากร และผู้ดูแลระบบอย่างละหนึ่งบัญชี เมื่อเข้าได้ครบให้เปลี่ยนเป็น `sso` แล้ว deploy อีกครั้ง

ระบบจับคู่เฉพาะบัญชีที่มีอยู่และเปิดใช้งาน โดยใช้อีเมลที่ยืนยันแล้วหรือรหัสจาก claim ที่ตั้งไว้ จึงต้องนำเข้ารายชื่อให้ครบก่อน บุคลากรจับคู่ด้วยอีเมล KKU ส่วนนักศึกษาที่ไม่มีอีเมลในรายชื่อจับคู่ด้วยรหัสนักศึกษา หากมหาวิทยาลัยไม่ส่ง `email_verified` แต่ยืนยันว่าอีเมลเชื่อถือได้ ให้ตั้ง `NUCARE_OIDC_TRUST_EMAIL=true`

ผู้ที่มีหลายโปรไฟล์ใน KKU เช่น เป็นทั้งนักศึกษาและบุคลากร ต้องเลือกโปรไฟล์เดิมทุกครั้ง ถ้าเลือกอีกโปรไฟล์ที่ใช้อีเมลเดียวกัน ระบบจะปฏิเสธด้วยเหตุผล `subject_conflict`

เมื่อเปลี่ยนเป็น `sso` ผู้ที่เข้าด้วยรหัสผ่านอยู่ต้องเข้าสู่ระบบใหม่ หากผู้ใช้เข้าไม่ได้ ให้ดูรหัสเหตุผลของ `auth.login.failed` ในบันทึกการใช้งาน การแก้อีเมลหรือรหัสประจำตัวในหน้าผู้ดูแลจะล้างการผูกเดิมและจับคู่ใหม่ครั้งถัดไป

หาก SSO ขัดข้อง ตั้ง `NUCARE_AUTH_LOGIN_MODE_FORCE=password` แล้ว deploy ใหม่เพื่อกลับไปใช้รหัสผ่าน ค่านี้ชนะค่าที่ตั้งจากหน้าเว็บ แก้เสร็จแล้วให้ลบออก เก็บรหัสผ่านของผู้ดูแลอย่างน้อยหนึ่งบัญชีไว้สำหรับกรณีนี้

### เปิด Sentry/แจ้งเตือน

ตั้ง `NUCARE_SENTRY_DSN` สำหรับ Sentry และ `NUCARE_ALERT_WEBHOOK_URL` สำหรับ webhook ใน `.env.faculty` แล้วใช้คำสั่ง Deploy เดิมเพื่อให้ Compose โหลดค่าใหม่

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

# กุญแจเข้ารหัสข้อความสุขภาพ — สำรองไว้นอกเครื่องด้วย
printf 'k1:%s\n' "$(openssl rand -base64 32)" > secrets/faculty/field_encryption_keys.txt

# รหัสไฟล์สำรอง — สำรองไว้นอกเครื่องด้วย
openssl rand -hex 32 > secrets/faculty/backup_passphrase.txt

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
# container server รันด้วยผู้ใช้ non-root node (uid/gid 1000) จึงต้องให้ uid 1000 อ่านไฟล์ secret ได้
# คงสิทธิ์โฟลเดอร์ secrets/faculty เป็น 700 (หรือ root:1000 โหมด 750) เพื่อกันผู้ใช้อื่นบนโฮสต์
sudo chown 1000:1000 secrets/faculty/*.txt
```

ไฟล์ที่ต้องมีและไม่ว่าง:

- `secrets/faculty/postgres_password.txt`
- `secrets/faculty/database_url.txt`
- `secrets/faculty/jwt_access_secret.txt`
- `secrets/faculty/jwt_refresh_secret.txt`
- `secrets/faculty/field_encryption_keys.txt`
- `secrets/faculty/admin_seed_password.txt`

## 3) ตรวจก่อน Deploy

```bash
chmod +x scripts/check-faculty-deploy.sh
./scripts/check-faculty-deploy.sh
```

สคริปต์ตรวจ: compose config, secret ครบ/ไม่ว่าง, gitignore, และ (ถ้ามี) docker build แบบเบา

## 4) Deploy

รุ่นนี้รัน container `server` และ `client` ด้วยผู้ใช้ non-root (`node`, uid/gid `1000`) และเก็บไฟล์อัปโหลดใน volume `site_media`, `profiles`, `activity_photos`

- **หากติดตั้งใหม่:** Docker จะสร้างทั้งสาม volume โดยสืบทอดสิทธิ์ `1000:1000` จาก image ให้อัตโนมัติ
- **หากอัปเกรดจากรุ่นเดิมที่รันเป็น root:** ให้ปรับเจ้าของไฟล์เดิมในทั้งสาม volume หนึ่งครั้งก่อนสตาร์ท container รุ่นใหม่:
  ```bash
  for vol in nucare_site_media nucare_profiles nucare_activity_photos; do
    docker run --rm -v "${vol}:/target" alpine:3.20 chown -R 1000:1000 /target
  done
  ```
- **Prisma migration ตอนสตาร์ท:** `server` รัน `./node_modules/.bin/prisma migrate deploy` อัตโนมัติก่อนเปิดพอร์ต ซึ่งปลอดภัยสำหรับ deployment แบบ single-replica ของ Compose คณะ หากขยายเป็นหลาย replica ให้ตั้ง `SKIP_PRISMA_MIGRATE=true` บน replica และรัน migration แยกก่อนปล่อยเวอร์ชัน
- **Log rotation:** ทุก service (`db`, `server`, `client`, `backup`) ใช้ logging driver `json-file` (`max-size: 10m`, `max-file: 5`)

RAM จำกัด — build ทีละ service:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml build server
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml build client
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --wait --wait-timeout 180
```

## 5) ผู้ดูแลระบบคนแรก

เซิร์ฟเวอร์สร้างให้เองเมื่อเริ่มครั้งแรกกับฐานข้อมูลที่ยังไม่มีผู้ดูแล พร้อมแบบประเมิน GHQ-28 และไม่เพิ่มข้อมูลตัวอย่างอื่น ถ้ายังไม่มีไฟล์รหัส log จะแสดง `seed.first_admin.failed` ให้เพิ่มไฟล์แล้วเริ่มระบบใหม่ หรือสั่งเอง:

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

### เพิ่มแบบประเมิน GHQ-28

เซิร์ฟเวอร์เพิ่มให้ในการติดตั้งครั้งแรก ระบบที่ติดตั้งก่อนหน้านี้และยังไม่มีแบบประเมินให้รัน:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec server npm run ghq28:seed
```

รันซ้ำได้ ถ้ามีแบบเดิมอยู่แล้วจะไม่เปลี่ยนแปลง นักศึกษาจะเห็นแบบประเมินหลังจากเจ้าหน้าที่เปิดรอบ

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

## 7) Backup ฐานข้อมูลและไฟล์อัปโหลด

`docker-compose.faculty.yml` มี service `backup` (`postgres:15-alpine` ที่เพิ่ม `openssl`) รัน `scripts/backup-loop.sh` อัตโนมัติทุกคืน (ค่าเริ่มต้น 02:00 `Asia/Bangkok`, เก็บย้อนหลัง `NUCARE_BACKUP_RETENTION_DAYS=14` วัน) บันทึกทั้ง `pg_dump -Fc` และ `.tar.gz` ของ `site_media`, `profiles`, `activity_photos` ลง volume `backups` ทุกไฟล์เข้ารหัสด้วยรหัสใน `NUCARE_BACKUP_PASSPHRASE_SECRET_FILE` และลงท้าย `.enc` ถ้าไม่มีรหัส การสำรองจะล้มเหลวแทนการเก็บไฟล์ที่อ่านได้

ขั้นตอนสำรองอัตโนมัติ/ด้วยมือ สำเนาออกนอกเครื่อง กู้คืนครบทั้ง DB และ upload volumes และซ้อมกู้คืนประจำเดือนอยู่ใน [คู่มือสำรองและกู้คืน](faculty-backup-runbook.md)

สั่งสำรองทันที 1 รอบผ่าน service `backup`:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec -T backup env NUCARE_BACKUP_RUN_ONCE=true /bin/sh /usr/local/bin/backup-loop.sh
```

ถอดรหัสไฟล์ตาม[คู่มือสำรองและกู้คืน](faculty-backup-runbook.md)ก่อน แล้วซ้อมกู้ dump และไฟล์อัปโหลดในฐานใหม่โดยไม่แตะ volume ที่ใช้งาน:

```bash
bash scripts/rehearse-faculty-restore.sh backups/nucare-YYYYMMDD-HHMMSS.dump \
  --media-archive backups/nucare-site-media-YYYYMMDD-HHMMSS.tar.gz \
  --profiles-archive backups/nucare-profiles-YYYYMMDD-HHMMSS.tar.gz \
  --activity-photos-archive backups/nucare-activity-photos-YYYYMMDD-HHMMSS.tar.gz
```

## 8) เปิดบริการผ่าน HTTPS

1. ให้ผู้ดูแลคณะตั้งโดเมน ใบรับรอง TLS และ reverse proxy ไปยัง `127.0.0.1:89` บนเครื่องเดียวกัน พร้อมเปลี่ยนเส้นทาง HTTP สาธารณะไป HTTPS หาก proxy อยู่คนละเครื่อง ให้ทำตาม[หัวข้อด้านล่าง](#เมื่อ-reverse-proxy-อยู่คนละเครื่อง)
2. ตั้ง `NUCARE_PUBLIC_APP_ORIGIN` เป็น HTTPS origin จริง คง `NUCARE_AUTH_COOKIE_SECURE=true` และ `NUCARE_AUTH_COOKIE_ALLOW_INSECURE=false`
3. ให้ HTTPS proxy เขียนทับ `X-Forwarded-For` ด้วย IP ต้นทางที่เชื่อถือได้ เช่น `proxy_set_header X-Forwarded-For $remote_addr;` สำหรับ Nginx ที่รับคำขอโดยตรงจากผู้ใช้ Faculty Compose ใช้ `NUCARE_TRUST_PROXY_HOPS=1` และให้ Next ส่ง header นี้ถึง API ระบบนับการใส่รหัสผิดต่อบัญชีและ IP (`NUCARE_AUTH_RATE_LIMIT_MAX`) พร้อมเพดานรวมต่อ IP (`NUCARE_AUTH_RATE_LIMIT_IP_MAX`) ตรวจการแบ่งโควตา login จากอย่างน้อยสอง IP จริงก่อนเปิด pilot และให้ request body limit รองรับ `NUCARE_JSON_BODY_LIMIT` ซึ่งมีค่าเริ่มต้น 4 MB
4. สร้าง image ใหม่และตรวจสุขภาพ รวมถึงทดสอบ login กับ refresh ผ่าน HTTPS:
   ```bash
   docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --build --wait
   ```

### เมื่อ reverse proxy อยู่คนละเครื่อง

ใช้กับ reverse proxy ส่วนกลางของมหาวิทยาลัยที่ส่งต่อมาเป็น HTTPS แก้ `.env.faculty` ดังนี้ แล้วรัน `bash scripts/deploy-faculty.sh`

```text
NUCARE_CLIENT_BIND_ADDRESS=0.0.0.0
NUCARE_TLS_ENABLED=true
NUCARE_TLS_PROXY_ADDRESS=<IP ของ reverse proxy>
```

- สคริปต์เพิ่ม service `tls` จาก [TLS override](../docker-compose.faculty.tls.yml) มารับพอร์ต 89 แทน `client` และสร้างใบรับรองภายในที่ `secrets/faculty/tls_certificate.pem` กับ `tls_key.pem` ให้ครั้งเดียว ผู้ใช้เห็นใบรับรองของมหาวิทยาลัย ไม่ใช่ไฟล์นี้
- ใบรับรองภายในลงนามเอง reverse proxy จึงต้องไม่ตรวจใบรับรองปลายทาง ถ้ามหาวิทยาลัยให้ใบรับรองมา ให้ตั้ง `NUCARE_TLS_CERTIFICATE_FILE` และ `NUCARE_TLS_KEY_FILE`
- reverse proxy ต้องส่ง IP ผู้ใช้ใน `X-Forwarded-For` ระบบรับค่านี้จาก `NUCARE_TLS_PROXY_ADDRESS` เท่านั้น ถ้าไม่ส่งมา ผู้ใช้ทุกคนจะถูกนับเป็น IP เดียวกันตอนจำกัดการใส่รหัสผิด
- เมื่อสั่ง Compose เองด้วย `up` ให้เพิ่ม `-f docker-compose.faculty.tls.yml` ทุกครั้ง ไม่เช่นนั้น `client` จะแย่งพอร์ต 89 กับ `tls`

ตรวจบนเครื่องคณะ ผลต้องเป็น `200`

```bash
curl -ks -o /dev/null -w '%{http_code}\n' https://127.0.0.1:89/api/health/ready
```

### HTTP สำหรับสาธิตด้วยข้อมูลจำลองบนเครื่องเดียวกัน

ตั้ง `NUCARE_PUBLIC_APP_ORIGIN=http://127.0.0.1:89` และใช้ bind address แบบ loopback
ตั้ง `NUCARE_AUTH_COOKIE_SECURE=false` กับ `NUCARE_AUTH_COOKIE_ALLOW_INSECURE=true` คู่กัน
หากเคยตั้ง `NUCARE_CLIENT_ORIGIN` ให้ปรับเป็น origin ที่ใช้สาธิตหรือเอาค่า override ออก

### เปิด AI chat เมื่อคณะอนุมัติ

เปิดหน้า Admin → ตั้งค่าระบบ → แชท AI ใส่ API key แล้วกด "บันทึกและเปิดใช้" ระบบลองเรียก KKU AI ก่อนเปิด เก็บ key แบบเข้ารหัส และมีผลทันทีโดยไม่ต้อง deploy ใหม่ ค่าที่ตั้งจากหน้าเว็บใช้แทนค่าใน `.env.faculty`

ถ้าต้องการเก็บ key เป็นไฟล์บนเซิร์ฟเวอร์แทน ให้ใช้วิธีด้านล่าง

สร้างไฟล์ `secrets/faculty/ai_api_key.txt` ด้วยสิทธิ์ `600` แล้วตั้ง `NUCARE_AI_API_KEY_SECRET_FILE` ให้ชี้ไปที่ไฟล์นี้ ตั้ง `NUCARE_STUDENT_AI_CHAT_ENABLED=true` เพื่อให้ preflight ตรวจ secret และใช้คำสั่งด้านล่างเพื่อเปิดบริการด้วย override หากใช้ SMTP อยู่ให้คง `-f docker-compose.faculty.smtp.yml` ในคำสั่งเดียวกัน

```bash
bash scripts/check-faculty-deploy.sh
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.ai.yml up -d --build --wait
```

ทดสอบแชทบน staging ด้วยข้อความสังเคราะห์ก่อนเปิดใช้ ให้ครบทั้งเรื่องทั่วไป ขอให้ทำการบ้าน และเรื่องวิกฤตทั้งแบบพูดตรงและพูดอ้อม แล้วให้ผู้เชี่ยวชาญของคณะอ่านคำตอบ ถ้า KKU Gen ตอบ `401` ให้ตรวจสถานะ key และสิทธิ์เข้าถึง API ของบัญชีที่ออก key ผ่านช่องทางของผู้ให้บริการ ระบบจะคืน `503 CHAT_UNAVAILABLE` และเก็บข้อความไว้ในห้องให้กดส่งอีกครั้ง

ข้อความล่าสุดและบทสนทนาในห้องย้อนหลังไม่เกิน 40 ข้อความ รวมถึงข้อความเรื่องวิกฤต จะส่งให้ผู้ให้บริการ AI เพื่อใช้ตอบ NUCare ไม่สร้างบันทึกข้อความข้ามห้องใหม่ งานล้างบันทึกเดิมยังใช้ระยะเก็บ 90 วัน เรื่องวิกฤต AI จะตอบต่อจากเรื่องที่เล่า ส่วนระบบแจ้งทีมดูแลและแสดงช่องทางติดต่อคนจริงเสมอเมื่อพบคำที่บอกอันตรายหรือ AI ประเมินว่าเสี่ยง ถ้า AI ไม่ตอบ ระบบใช้คำตอบสำรองที่มีเบอร์ 1323 และ 1669

ปิด AI chat จากหน้าเดียวกัน หรือถ้าไม่เคยตั้งจากหน้าเว็บ ให้ตั้ง `NUCARE_STUDENT_AI_CHAT_ENABLED=false` ในไฟล์ env แล้วรัน base Compose อีกครั้งพร้อม SMTP override ถ้ามี

## 9) Rollback เฉพาะ NUCARE

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml stop
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml rm -f
# เก็บ volume: ห้าม down -v ถ้ายังต้องการข้อมูล
# ห้ามแตะ train_nu_*, wp_*, nu_alumni_*, uptime-kuma
```

## เอกสารปฏิบัติการ

- [รับมือเหตุขัดข้อง](incident-response.md)
- [หมุนเวียนรหัสผ่านและกุญแจ](secret-rotation.md)
- [สำรองและกู้คืนข้อมูล](faculty-backup-runbook.md)

## หมายเหตุความปลอดภัย

- ห้ามใส่รหัสผ่าน / JWT / API key ใน `.env.faculty` หรือ Compose
- ห้ามเปิดพอร์ต 5432 / 5000 ออก host
- เอกสารนี้ไม่มี credential จริง
