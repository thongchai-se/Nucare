# Runbook: สำรองและกู้คืน NUCARE (คณะ)

เอกสารนี้สำหรับ IT คณะ — สำรองข้อมูลก่อนอัปเกรด / ปิดปรับปรุง / แก้ปัญหา และกู้คืนเมื่อจำเป็น

## ขอบเขต

| สิ่งที่สำรอง | วิธี | หมายเหตุ |
|---|---|---|
| ฐานข้อมูลทั้งระบบ | `pg_dump` ผ่าน container `db` | รวมผู้ใช้ แบบสอบถาม คำตอบ audit ฯลฯ |
| แบบสอบถาม (ไฟล์ CSV/JSON) | `npm run survey:backup` ใน `server/` | สำรองเนื้อหาแบบประเมินแยก ไม่แทน DB dump |
| ไฟล์อัปโหลด (`uploads/site-media`, `uploads/profiles`, `uploads/activity-photos`) | สำรอง volume ในช่วงเดียวกับฐานข้อมูล | รวมรูปโปรไฟล์และเบอร์ติดต่อที่บุคลากรเลือกแชร์ เก็บแบบจำกัดสิทธิ์ |

Secrets (JWT, DB password, API key) อยู่ใน `secrets/faculty/` — สำรองแยกตามนโยบายคณะ **อย่าใส่ใน git**

## ความถี่ที่แนะนำ

- **รายวัน:** dump ฐานข้อมูลอัตโนมัติ (cron) เก็บอย่างน้อย 7 วัน
- **ก่อนปิดปรับปรุง / อัปเกรด / migrate:** dump ทันที 1 ไฟล์
- **ก่อนลบแบบสอบถามที่มีคำตอบ:** ใช้ `survey:backup` หรือ dump ทั้ง DB

## 1) สำรองฐานข้อมูล (Docker คณะ)

รันจาก root โปรเจกต์ที่มี `.env.faculty` และ `docker-compose.faculty.yml`:

```bash
umask 077
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
  pg_dump -U nucare -d nucare -Fc > "backups/nucare-${STAMP}.dump"

ls -lh "backups/nucare-${STAMP}.dump"
```

ตรวจว่าไฟล์ไม่ว่าง (ขนาดมากกว่าไม่กี่ KB)

## 2) ซ้อมกู้คืนและสำรองสื่อ

ใช้ชุดสำรองที่ทีมสร้างและอนุมัติในสภาพแวดล้อมที่ควบคุมสิทธิ์ สคริปต์อ่าน dump จากไฟล์ สร้าง PostgreSQL ใน container ชั่วคราวแบบไม่มีเครือข่าย ฐานใหม่ใช้พื้นที่หน่วยความจำชั่วคราว ให้เลือกเครื่องที่มีพื้นที่พอกับขนาดฐานหลัง restore

```bash
bash scripts/rehearse-faculty-restore.sh backups/nucare-YYYYMMDD-HHMMSS.dump
```

เก็บ dump และไฟล์สื่อไว้นอก repo ในที่เก็บที่คณะอนุญาต สำรองไฟล์สื่อในช่วงเดียวกับฐานข้อมูล หากกำลังอัปเกรดจากรุ่นก่อนมี volume ให้ทำก่อน recreate container เดิม หากมีเพียงสื่อที่มากับตัวเว็บ อาจไม่มีโฟลเดอร์อัปโหลดให้สำรอง

```bash
umask 077
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T server \
  tar -czf - -C /app/uploads/site-media . > backups/nucare-media-YYYYMMDD-HHMMSS.tar.gz
tar -tzf backups/nucare-media-YYYYMMDD-HHMMSS.tar.gz
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T server \
  tar -czf - -C /app/uploads profiles activity-photos > backups/nucare-profile-activity-YYYYMMDD-HHMMSS.tar.gz
```

ตรวจ dump กับ archive สื่อของชุดเดียวกันในขั้นตอนเดียว สคริปต์อ่าน archive แบบไม่แตกไฟล์ ตรวจว่าไฟล์สื่อที่ฐานข้อมูลอ้างถึงมีอยู่และอ่านได้ แล้วรายงานเวลาซ้อมกู้

```bash
bash scripts/rehearse-faculty-restore.sh backups/nucare-YYYYMMDD-HHMMSS.dump \
  --media-archive backups/nucare-media-YYYYMMDD-HHMMSS.tar.gz
```

ซ้อมกู้ไฟล์จากชุดเดียวกันใน **volume สื่อ staging** ของ Compose ก่อน ตรวจชื่อไฟล์และเปิดรูปจากหน้าเว็บ หากเป็นการย้ายสื่อเดิมลง volume ใหม่ ให้ยืนยันว่าเป็น volume เป้าหมายและว่างก่อนกู้ ทำคำสั่งกู้เฉพาะจาก archive ที่ทีมสร้างเอง

```bash
docker compose -p nucare-staging --env-file .env.faculty.staging -f docker-compose.faculty.yml exec -T server \
  tar -xzf - -C /app/uploads/site-media < backups/nucare-media-YYYYMMDD-HHMMSS.tar.gz
docker compose -p nucare-staging --env-file .env.faculty.staging -f docker-compose.faculty.yml exec -T server \
  tar -xzf - -C /app/uploads < backups/nucare-profile-activity-YYYYMMDD-HHMMSS.tar.gz
```

บันทึกเวลาที่ใช้กู้ ความใหม่ของข้อมูลจากชุดสำรอง และผลตรวจหน้าเว็บก่อนอนุมัติ pilot

## 3) กู้คืนเมื่อเกิดเหตุจริง

**ระวัง:** ทับข้อมูลใน volume ปัจจุบัน — ยืนยันชื่อไฟล์ dump ก่อน

1. แจ้งผู้ใช้ / เปิดโหมดปิดปรับปรุงจาก Admin → ตั้งค่าระบบ (พิมพ์ `ปิดปรับปรุง` เพื่อยืนยัน)
2. หยุดเขียนงานชั่วคราว:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml stop server client
```

3. กู้คืน:

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml exec -T db \
  pg_restore -U nucare -d nucare --single-transaction --exit-on-error --clean --if-exists \
  < backups/nucare-YYYYMMDD-HHMMSS.dump
```

4. รอ API พร้อมก่อนเปิดเว็บ แล้วตรวจ health ผ่านเส้นทางเดียวกับผู้ใช้

```bash
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  start --wait --wait-timeout 120 server
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml \
  start --wait --wait-timeout 120 client
curl -fsS http://127.0.0.1:89/api/health
```

5. เปิดระบบจากหน้าตั้งค่าแอดมินเมื่อพร้อม

## 4) สำรองแบบสอบถาม (ทางเลือก)

จากเครื่องที่มี `DATABASE_URL` ชี้ฐานที่ต้องการ:

```bash
cd server
npm run survey:backup
```

ไฟล์อยู่ใต้ `server/backups/surveys/` (หรือ `SURVEY_BACKUP_DIR`)

## 5) แอดมินอย่างน้อย 2 คน

- สร้างบัญชีบุคลากรบทบาท ADMIN คนที่สองจาก **จัดการบุคลากร** (ต้องพิมพ์ `ADMIN` เพื่อยืนยัน)
- เก็บรหัส seed / รหัสชั่วคราวตามนโยบายคณะ — ผู้ใช้ใหม่ถูกบังคับเปลี่ยนรหัสเมื่อเข้าสู่ระบบครั้งแรก
- ห้ามลดสิทธิ์ / ปิด / ลบแอดมินคนสุดท้ายที่ยังใช้งาน (ระบบกันไว้แล้ว)

## 6) Checklist ก่อนปิดปรับปรุง

- [ ] `pg_dump` สำเร็จและเก็บนอกเครื่องถ้าเป็นไปได้
- [ ] มีแอดมินอย่างน้อย 1 คนที่ล็อกอินได้ระหว่างปิดปรับปรุง
- [ ] ข้อความแจ้งผู้ใช้ในหน้าตั้งค่าระบบครบ
- [ ] ยืนยันปิดด้วยการพิมพ์ `ปิดปรับปรุง`

## อ้างอิง

- Deploy คณะ: [docker-faculty.md](./docker-faculty.md) §7–9
- บัญชีทดสอบโลคัล: `data.md` (อย่าใช้บนเซิร์ฟเวอร์คณะ)
