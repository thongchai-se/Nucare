# Runbook: สำรองและกู้คืน NUCARE (คณะ)

เอกสารนี้สำหรับ IT คณะ — สำรองข้อมูลก่อนอัปเกรด / ปิดปรับปรุง / แก้ปัญหา และกู้คืนเมื่อจำเป็น

## เป้าหมาย RPO / RTO (ปรับแก้ได้ตามนโยบายคณะ)

| เป้าหมาย | ค่าเริ่มต้น | ความหมายและข้อกำหนดรองรับ |
|---|---|---|
| **RPO** (ข้อมูลสูญหายได้สูงสุด) | **24 ชั่วโมง** | service `backup` สำรองฐานข้อมูลและ upload volumes อัตโนมัติทุกคืน (ค่าเริ่มต้น 02:00 `Asia/Bangkok`) |
| **RTO** (เวลากู้คืนระบบสูงสุด) | **4 ชั่วโมง** | รวมเวลาเตรียมเครื่อง/volume, `pg_restore`, กู้คืน upload volumes (`site-media`, `profiles`, `activity-photos`) และตรวจ health |

หากนโยบายคณะต้องการ RPO/RTO เข้มขึ้น ให้ปรับความถี่ใน `NUCARE_BACKUP_INTERVAL_SECONDS` หรือเพิ่มสำรองก่อนช่วงใช้งานหนาแน่น แล้วอัปเดตตารางนี้ให้ตรงกัน

## ขอบเขต

| สิ่งที่สำรอง | วิธี | หมายเหตุ |
|---|---|---|
| ฐานข้อมูลทั้งระบบ | `pg_dump -Fc` (อัตโนมัติผ่าน service `backup` หรือ `exec db`) | รวมผู้ใช้ แบบสอบถาม คำตอบ audit ฯลฯ |
| แบบสอบถาม (ไฟล์ CSV/JSON) | `npm run survey:backup` ใน `server/` | สำรองเนื้อหาแบบประเมินแยก ไม่แทน DB dump |
| ไฟล์อัปโหลด (`site-media`, `profiles`, `activity-photos`) | `tar.gz` จาก upload volumes ในรอบเดียวกับฐานข้อมูล | รวมรูปโปรไฟล์และเบอร์ติดต่อที่บุคลากรเลือกแชร์ เก็บแบบจำกัดสิทธิ์ |

Secrets (JWT, DB password, field encryption key, API key) อยู่ใน `secrets/faculty/` — สำรองแยกในที่ปลอดภัยตามนโยบายคณะ **อย่าใส่ใน git** และ **ต้องเก็บ `field_encryption_keys.txt` ควบคู่ชุดสำรอง DB** มิฉะนั้นจะถอดรหัสข้อความสุขภาพในฐานหลังกู้คืนไม่ได้

## ความถี่และการซ้อมที่แนะนำ

- **รายคืน (อัตโนมัติ):** service `backup` ใน `docker-compose.faculty.yml` รัน `scripts/backup-loop.sh` เก็บใน volume `backups` (`nucare_backups`) และคงไว้ตาม `NUCARE_BACKUP_RETENTION_DAYS` (ค่าเริ่มต้น **14 วัน**)
- **สำเนาออกนอกเครื่อง (รายวัน):** คัดลอกชุดสำรองจาก volume `backups` ไปเก็บนอกเซิร์ฟเวอร์ (ดูหัวข้อสำเนาออกนอกเครื่องด้านล่าง)
- **ก่อนปิดปรับปรุง / อัปเกรด / migrate:** สั่งสำรองทันที 1 ชุดก่อนเริ่มงาน
- **ซ้อมกู้คืนประจำเดือน:** ทดสอบ `scripts/rehearse-faculty-restore.sh` อย่างน้อยเดือนละ 1 ครั้ง (ดูหัวข้อซ้อมกู้คืนประจำเดือน)
- **ก่อนลบแบบสอบถามที่มีคำตอบ:** ใช้ `survey:backup` หรือ dump ทั้ง DB

## 1) สำรองข้อมูลอัตโนมัติและสำรองทันที (Docker คณะ)

### 1.1 สำรองอัตโนมัติรายคืน (service `backup`)

`docker-compose.faculty.yml` เปิด service `backup` (`postgres:15-alpine`) โดยค่าเริ่มต้น รัน `scripts/backup-loop.sh` ทุกคืนตาม `NUCARE_BACKUP_HOUR` (ค่าเริ่มต้น `2` เวลา `Asia/Bangkok`) สร้างชุดไฟล์ใน `/backups` (volume `nucare_backups`):

- `nucare-YYYYMMDD-HHMMSS.dump` (PostgreSQL custom format)
- `nucare-site-media-YYYYMMDD-HHMMSS.tar.gz`
- `nucare-profiles-YYYYMMDD-HHMMSS.tar.gz`
- `nucare-activity-photos-YYYYMMDD-HHMMSS.tar.gz`

สั่งรันสำรองทันที 1 รอบ (เช่น ก่อนอัปเกรด) และดูรายการไฟล์ใน volume:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec -T backup env NUCARE_BACKUP_RUN_ONCE=true /bin/sh /usr/local/bin/backup-loop.sh

docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  exec -T backup ls -lh /backups
```

#### ตรวจผลการสำรอง

service `backup` บันทึกเวลาที่สำเร็จและล้มเหลวล่าสุดใน volume `backup_status` ซึ่งไม่มีไฟล์สำรองอยู่ เมื่อรอบล่าสุดล้มเหลว หรือไม่มีรอบที่สำเร็จเกิน 26 ชั่วโมง:

- แดชบอร์ดและหน้าตั้งค่าระบบของ Admin แสดงคำเตือนพร้อมเวลาที่สำเร็จล่าสุด
- ระบบส่งอีเมลถึง Admin ทุกบัญชีที่เปิดใช้งาน และ `ALERT_WEBHOOK_URL` ถ้าตั้งไว้ วันละหนึ่งครั้งจนกว่าจะสำเร็จ (เริ่ม API ใหม่จะส่งอีกครั้ง)
- `docker compose ps` แสดง service `backup` เป็น `unhealthy`

ดูสาเหตุจาก log แก้ไข แล้วสั่งสำรองทันทีด้วยคำสั่งด้านบน คำเตือนบนหน้าเว็บจะหายเมื่อโหลดหน้าใหม่หลังสำรองสำเร็จ

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml logs --tail 50 backup
```

เมื่อ service เริ่มทำงานแล้วพบว่ารอบก่อนล้มเหลวหรือเลยกำหนด จะสำรองให้ทันที หากเปลี่ยน `NUCARE_BACKUP_INTERVAL_SECONDS` ให้นานกว่า 24 ชั่วโมง ต้องปรับเกณฑ์ 26 ชั่วโมงใน `scripts/backup-loop.sh` และ `server/src/lib/backup-status.ts` ด้วย

### 1.2 การเข้ารหัสชุดสำรอง

ไฟล์สำรองทุกไฟล์เข้ารหัสเสมอด้วยรหัสใน `secrets/faculty/backup_passphrase.txt` (ตั้ง path ที่ `NUCARE_BACKUP_PASSPHRASE_SECRET_FILE`) สคริปต์ติดตั้งและ deploy สร้างไฟล์นี้ให้เมื่อยังไม่มี **ถ้าไฟล์นี้หายจะเปิดไฟล์สำรองไม่ได้** ให้เก็บสำเนาในคลังรหัสของคณะ แยกจากไฟล์สำรอง ไฟล์ที่สำรองไว้ก่อนเปิดใช้การเข้ารหัสยังเป็นไฟล์ธรรมดาและถูกลบเองเมื่อครบ 14 วัน

- สคริปต์จะใช้ `age` (กรณีไฟล์เป็น public key `age1...` และมีไบนารี `age`) หรือ `openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt` (สร้างไฟล์ลงท้าย `.enc` และลบไฟล์ไม่เข้ารหัสทันที)
- ถอดรหัสทั้งชุดก่อนนำไปกู้คืนหรือซ้อมกู้ แล้วลบไฟล์ที่ถอดแล้วเมื่อใช้เสร็จ:

```bash
umask 077
for file in backups/nucare-*YYYYMMDD-HHMMSS*.enc; do
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
    -pass file:secrets/faculty/backup_passphrase.txt \
    -in "$file" -out "${file%.enc}"
done
```

### 1.3 สำรองด้วยมือลงเครื่องโฮสต์โดยตรง

ไฟล์จากวิธีนี้ไม่ได้เข้ารหัส ใช้เฉพาะเมื่อ service `backup` ใช้ไม่ได้ และลบไฟล์เมื่อใช้เสร็จ

รันจาก root โปรเจกต์ที่มี `.env.faculty` และ `docker-compose.faculty.yml`:

```bash
umask 077
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
  pg_dump -U nucare -d nucare -Fc > "backups/nucare-${STAMP}.dump"

docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T server \
  tar -czf - -C /app/uploads/site-media . > "backups/nucare-site-media-${STAMP}.tar.gz"
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T server \
  tar -czf - -C /app/uploads/profiles . > "backups/nucare-profiles-${STAMP}.tar.gz"
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T server \
  tar -czf - -C /app/uploads/activity-photos . > "backups/nucare-activity-photos-${STAMP}.tar.gz"

ls -lh backups/nucare-*"${STAMP}"*
```

ตรวจว่าไฟล์ dump ไม่ว่าง (ขนาดมากกว่าไม่กี่ KB)

## 1.4 สำเนาออกนอกเครื่อง (Off-site Copy)

volume `nucare_backups` อยู่บนดิสก์เครื่องเดียวกับฐานข้อมูล จึง **ไม่ป้องกันเหตุเครื่อง/ดิสก์เสีย** ให้ตั้งงานคัดลอกออกนอกเครื่องทุกวัน (เช่น cron บนโฮสต์หลังเวลาสำรอง 1 ชั่วโมง):

1. ดึงชุดสำรองล่าสุดจาก volume `nucare_backups` ลงโฟลเดอร์ชั่วคราวสิทธิ์ `0700` บนโฮสต์ หรืออ่านผ่าน container แบบ read-only:
   ```bash
   umask 077
   mkdir -p /var/backups/nucare-export
   docker run --rm -v nucare_backups:/backups:ro -v /var/backups/nucare-export:/out \
     alpine:3.20 sh -c 'cp -au /backups/nucare-* /out/ 2>/dev/null || true'
   ```
2. ส่งไฟล์ไปยังที่เก็บแยกเครื่องที่คณะอนุมัติ (NAS คณะ / backup server แยกเครื่อง / object storage ภายใน) ด้วยช่องทางเข้ารหัส (`rsync -az --remove-source-files -e ssh`, `scp`, หรือ `rclone`)
3. แยกเก็บไฟล์ passphrase และ `secrets/faculty/field_encryption_keys.txt` ในคลังรหัสของคณะ คนละตำแหน่งกับไฟล์ dump
4. กำหนด retention ฝั่ง off-site (เช่น รายวัน 14–30 วัน และ snapshot รายเดือนตามนโยบายคณะ)

## 2) ซ้อมกู้คืนและตรวจความครบถ้วนของไฟล์อัปโหลด

ใช้ชุดสำรองที่ทีมสร้างและอนุมัติในสภาพแวดล้อมที่ควบคุมสิทธิ์ สคริปต์อ่าน dump จากไฟล์ สร้าง PostgreSQL ใน container ชั่วคราวแบบไม่มีเครือข่าย ฐานใหม่ใช้พื้นที่หน่วยความจำชั่วคราว ให้เลือกเครื่องที่มีพื้นที่พอกับขนาดฐานหลัง restore

ตรวจ dump พร้อม archive ทั้ง 3 upload volumes (`site-media`, `profiles`, `activity-photos`) ในคำสั่งเดียว สคริปต์ตรวจ archive แบบไม่แตกไฟล์ ยืนยันว่าไฟล์ที่ฐานข้อมูลอ้างถึงมีอยู่จริง อ่านได้ ไม่ว่าง และไม่มีชื่อไฟล์ผิดรูปแบบ แล้วรายงานเวลาซ้อมกู้:

```bash
bash scripts/rehearse-faculty-restore.sh backups/nucare-YYYYMMDD-HHMMSS.dump \
  --media-archive backups/nucare-site-media-YYYYMMDD-HHMMSS.tar.gz \
  --profiles-archive backups/nucare-profiles-YYYYMMDD-HHMMSS.tar.gz \
  --activity-photos-archive backups/nucare-activity-photos-YYYYMMDD-HHMMSS.tar.gz
```

ซ้อมกู้ไฟล์จากชุดเดียวกันลง **staging volumes** ของ Compose เพื่อตรวจเปิดรูปจากหน้าเว็บจริง (ตั้งเจ้าของกลับเป็น `1000:1000` ให้ตรงกับผู้ใช้ non-root `node` ใน container `server`):

```bash
docker compose -p nucare-staging --env-file .env.faculty.staging -f docker-compose.faculty.yml stop server client
for pair in \
  "site_media:backups/nucare-site-media-YYYYMMDD-HHMMSS.tar.gz" \
  "profiles:backups/nucare-profiles-YYYYMMDD-HHMMSS.tar.gz" \
  "activity_photos:backups/nucare-activity-photos-YYYYMMDD-HHMMSS.tar.gz"; do
  vol="${pair%%:*}"
  archive="${pair#*:}"
  docker run --rm -i -v "nucare-staging_${vol}:/target" alpine:3.20 \
    sh -ec 'find /target -mindepth 1 -delete && tar -xzf - -C /target && chown -R 1000:1000 /target' < "$archive"
done
docker compose -p nucare-staging --env-file .env.faculty.staging -f docker-compose.faculty.yml start server client
```

### ซ้อมกู้คืนประจำเดือน (Monthly Restore Rehearsal)

อย่างน้อย **เดือนละ 1 ครั้ง** (แนะนำสัปดาห์ทำงานแรกของเดือน):

1. เลือกชุดสำรองจริงล่าสุดจาก off-site (ถอดรหัสหากเข้ารหัสไว้) เพื่อยืนยันว่าชุดสำรองนอกเครื่องและ passphrase ใช้งานได้จริง
2. รัน `scripts/rehearse-faculty-restore.sh` พร้อม `--media-archive`, `--profiles-archive`, `--activity-photos-archive`
3. ตรวจว่าเวลาซ้อมกู้คืนอยู่ในกรอบ **RTO (≤ 4 ชั่วโมง)** และไม่มี `missing` หรือ `invalid entries`
4. บันทึกผลการซ้อมในบันทึกการดูแลระบบของคณะ: วันที่ซ้อม, timestamp ของชุดสำรอง, ชื่อผู้ซ้อม, เวลาที่ใช้ (วินาที/นาที), ผลตรวจ `site-media` / `profiles` / `activity-photos`, และประเด็นที่ต้องแก้ไข

## 3) กู้คืนเมื่อเกิดเหตุจริง

**ระวัง:** ทับข้อมูลในฐานข้อมูลและ upload volumes ปัจจุบัน — ยืนยันชื่อไฟล์ชุดสำรอง (timestamp เดียวกันทั้งหมด) ก่อนดำเนินการ

1. แจ้งผู้ใช้ / เปิดโหมดปิดปรับปรุงจาก Admin → ตั้งค่าระบบ (พิมพ์ `ปิดปรับปรุง` เพื่อยืนยัน) หากระบบยังเข้าได้
2. หยุดเขียนงานชั่วคราว (รวม `backup` เพื่อไม่ให้ชนระหว่างกู้คืน):

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml stop client server backup
```

3. กู้คืนฐานข้อมูล (`pg_restore`):

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
  pg_restore -U nucare -d nucare --single-transaction --exit-on-error --clean --if-exists \
  < backups/nucare-YYYYMMDD-HHMMSS.dump
```

4. กู้คืน upload volumes (`site_media`, `profiles`, `activity_photos`) จากชุดสำรองเวลาเดียวกันหลัง `pg_restore` สำเร็จ (ล้างไฟล์เดิมใน volume แล้วแตกไฟล์ใหม่พร้อมตั้งเจ้าของเป็น `1000:1000` สำหรับผู้ใช้ non-root `node`):

```bash
docker run --rm -i -v nucare_site_media:/target alpine:3.20 \
  sh -ec 'find /target -mindepth 1 -delete && tar -xzf - -C /target && chown -R 1000:1000 /target' \
  < backups/nucare-site-media-YYYYMMDD-HHMMSS.tar.gz

docker run --rm -i -v nucare_profiles:/target alpine:3.20 \
  sh -ec 'find /target -mindepth 1 -delete && tar -xzf - -C /target && chown -R 1000:1000 /target' \
  < backups/nucare-profiles-YYYYMMDD-HHMMSS.tar.gz

docker run --rm -i -v nucare_activity_photos:/target alpine:3.20 \
  sh -ec 'find /target -mindepth 1 -delete && tar -xzf - -C /target && chown -R 1000:1000 /target' \
  < backups/nucare-activity-photos-YYYYMMDD-HHMMSS.tar.gz
```

5. สตาร์ทบริการกลับขึ้นตามลำดับ รอ API พร้อมก่อนเปิดเว็บ แล้วตรวจ health และไฟล์สื่อผ่านเส้นทางเดียวกับผู้ใช้:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  up -d --no-build --wait --wait-timeout 180
curl -fsS http://127.0.0.1:89/api/health
```

ถ้าเปิด `NUCARE_TLS_ENABLED=true` ให้เพิ่ม `-f docker-compose.faculty.tls.yml` ในคำสั่ง `up` และตรวจด้วย `curl -fksS https://127.0.0.1:89/api/health` แทน

6. ตรวจหน้าเว็บจริง (แบนเนอร์/สื่อหน้าแรก รูปโปรไฟล์ อัลบั้มกิจกรรม และข้อมูลหลัก) จากนั้นปิดโหมดปิดปรับปรุงในหน้าตั้งค่าแอดมินเมื่อพร้อม

## 4) สำรองแบบสอบถาม (ทางเลือก)

จากเครื่องที่มี `DATABASE_URL` ชี้ฐานที่ต้องการ:

```bash
cd server
npm run survey:backup
```

ไฟล์อยู่ใต้ `server/backups/surveys/` (หรือ `SURVEY_BACKUP_DIR`)

## 5) แอดมินอย่างน้อย 2 คน

- สร้างบัญชีบุคลากรบทบาท ADMIN คนที่สองจาก **จัดการบุคลากร** (ต้องพิมพ์ `ADMIN` เพื่อยืนยัน)
- ตั้งรหัสผ่านผู้ดูแลระบบในฟอร์มเดียวกัน และเก็บรหัสตามนโยบายคณะ
- ห้ามลดสิทธิ์ / ปิด / ลบแอดมินคนสุดท้ายที่ยังใช้งาน (ระบบกันไว้แล้ว)

## 6) Checklist ก่อนปิดปรับปรุง

- [ ] สั่งสำรอง DB และ upload volumes (`site-media`, `profiles`, `activity-photos`) สำเร็จและคัดลอกออกนอกเครื่องแล้ว
- [ ] มีแอดมินอย่างน้อย 1 คนที่ล็อกอินได้ระหว่างปิดปรับปรุง
- [ ] ข้อความแจ้งผู้ใช้ในหน้าตั้งค่าระบบครบ
- [ ] ยืนยันปิดด้วยการพิมพ์ `ปิดปรับปรุง`

## อ้างอิง

- Deploy คณะ: [docker-faculty.md](./docker-faculty.md) §7–9
- บัญชีทดสอบโลคัล: `data.md` (อย่าใช้บนเซิร์ฟเวอร์คณะ)
