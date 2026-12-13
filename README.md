# NUCARE

ระบบดูแลและติดตามสุขภาวะนักศึกษา คณะพยาบาลศาสตร์ มหาวิทยาลัยขอนแก่น

## โครงหลัก

- `client/` — Next.js ฝั่งเว็บ
- `server/` — Express + Prisma API
- `docker-compose*.yml` — local / test / prod / faculty
- `server/prisma/schema.prisma` — โมเดลข้อมูล
- `server/src/routes/` — จุดเข้า API ตามบทบาท
- `client/src/app/(app)/` — หน้าทำงานของแต่ละบทบาท (URL เป็น `/student`, `/admin`, ฯลฯ)

ของใช้เฉพาะเครื่อง (ไม่ขึ้น git): `status.md`, `data.md`, `.cursor/`, `.skill/`, `.impeccable/`, `all/`, `.env.faculty`, ไฟล์จริงใน `secrets/`

## รันในเครื่อง

```powershell
docker compose up -d db
if (!(Test-Path server\.env.local)) { Copy-Item server\.env.example server\.env.local }
if (!(Test-Path client\.env.local)) { Copy-Item client\.env.example client\.env.local }
cd server
# ระบุฐาน Docker ในเครื่องให้ทั้ง Prisma และ API ใช้ฐานเดียวกัน แม้มี .env ของ Neon อยู่
$env:DATABASE_URL = 'postgresql://nucare:nucare_password@127.0.0.1:5432/nucare?schema=public'
$env:DIRECT_URL = $env:DATABASE_URL
npm install
npm run prisma:deploy
npm run dev
```

```powershell
cd client
npm install
npm run dev
```

เว็บ: `http://localhost:3000` — API health: `http://localhost:5000/api/health`

เมื่อไม่ได้ตั้งค่าผ่าน shell ตัว API และ Prisma CLI อ่าน `server/.env` ก่อน แล้วใช้ `.env.local` เติมค่าที่ยังไม่มี
ตั้ง `DATABASE_URL` และ `DIRECT_URL` คู่กันเมื่อสลับฐาน และตรวจ `npx prisma migrate status` ก่อน deploy

### ตรวจการเข้าสู่ระบบหลังแก้โค้ด

- ใช้ URL เดียวกันตลอดการทดสอบ คุกกี้ของ `localhost` และ `127.0.0.1` แยกกัน สำหรับเครื่องพัฒนาให้ตั้ง `CLIENT_ORIGIN=http://localhost:3000,http://127.0.0.1:3000` ใน `server/.env` แล้วเริ่ม API ใหม่เมื่อเปลี่ยนค่า ใช้ origin จริงของเว็บเมื่อ deploy
- เมื่อเปิดเว็บทดสอบเพิ่ม ให้ใช้พอร์ตแยก Next.js จะสร้างไฟล์ใน `.next-dev-<port>` ของแต่ละพอร์ต สำหรับ local dev ให้ตั้ง `NUCARE_API_PROXY_URL` เป็นปลายทาง API เมื่อมี proxy แล้ว เบราว์เซอร์จะส่งคำขอผ่าน origin ของเว็บ
- เปิด Network ในเบราว์เซอร์แล้วตรวจผ่าน URL เดียวกับหน้าเว็บ เริ่มจาก `GET /api/health` และ `GET /api/auth/session` จากนั้นส่งฟอร์มเข้าสู่ระบบแล้วดูสถานะ `POST /api/auth/login` หากไม่เกิดคำขอ ให้ตรวจ Console และสถานะไฟล์ `/_next/static` ก่อนตรวจบัญชี
- `401` ให้ตรวจข้อมูลเข้าสู่ระบบ `403` ที่ระบุ `Invalid request origin` ให้เทียบ scheme, host และ port กับ `CLIENT_ORIGIN` หากได้ `5xx` ให้ดู log API และตรวจ Prisma migrations หากล็อกอินได้ `200` แต่ถูกเด้งกลับ ให้ตรวจว่าเบราว์เซอร์เก็บคุกกี้และ `/api/auth/session` คืนบัญชีหลังเปิดหน้าใหม่
- หลังเปลี่ยน config, auth, proxy, layout หรือ loading ให้ทดสอบด้วยบัญชีสังเคราะห์ในเบราว์เซอร์จนเข้าหน้าตามบทบาทได้และเซสชันยังอยู่หลังฮาร์ดรีเฟรช

## ตรวจด้วย PostgreSQL แยก

GitHub Actions รัน lint, typecheck, unit tests, Prisma migrations และ integration tests กับ PostgreSQL 15 ที่สร้างใหม่ในแต่ละงาน ทดสอบในเครื่องได้จาก `server/` ด้วยฐานทดสอบเฉพาะที่พอร์ต `5433`

```powershell
npm run test:db:up
$env:DATABASE_URL = 'postgresql://nucare:nucare_test_password@127.0.0.1:5433/nucare_test?schema=public'
$env:DIRECT_URL = $env:DATABASE_URL
npm run prisma:deploy
npm run test:integration
```

## Deploy เซิร์ฟเวอร์คณะผ่าน HTTPS

รายละเอียดเต็ม: `docs/docker-faculty.md`

สำหรับรอบ pilot ใช้ [เกณฑ์ staging, smoke และ restore](docs/faculty-pilot.md)

```bash
cp .env.faculty.example .env.faculty
mkdir -p secrets/faculty
# ตั้ง HTTPS origin จริงและสร้าง secret files ตาม docs/docker-faculty.md (อย่า commit)
chmod +x scripts/check-faculty-deploy.sh
./scripts/check-faculty-deploy.sh
docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml up -d --build
```

## การตั้งค่าข้อมูลสุขภาพนักศึกษา

- ตั้ง `NEXT_PUBLIC_PDPA_CONTACT_EMAIL` เป็นอีเมลติดต่อของคณะก่อน build client ระบบซ่อนลิงก์อีเมลเมื่อไม่มีค่า
- ใช้ `HEALTH_DATA_CONSENT_VERSION` ใน `server/src/lib/health-data-consent.ts` เมื่อเผยแพร่ประกาศฉบับใหม่ นักศึกษาต้องยินยอมฉบับปัจจุบันก่อนเริ่มส่งข้อมูลสุขภาพผ่านแบบประเมิน แชท AI หรือขอคำปรึกษา
- ให้คณะกำหนด `HEALTH_DATA_RETENTION_DAYS` เป็นวันเต็ม งานรันเมื่อเริ่มเซิร์ฟเวอร์และทุก 24 ชั่วโมง โดยเว้นว่างเพื่อปิดงาน งานเลือกบัญชีบทบาทนักศึกษาที่ปิดใช้งานและไม่ได้เปลี่ยนข้อมูลบัญชีตั้งแต่ก่อนจุดตัด ใช้เวลาที่แก้ไขหรือเวลาของเหตุการณ์ที่เกี่ยวข้อง และข้ามทั้งบัญชีถ้ามีการดูแลใหม่ เคสหรือรอบแบบประเมินเปิดอยู่ หรือมีคำขอลบที่รอพิจารณา
- ผู้ดูแลตรวจภาระเก็บรักษาก่อนอนุมัติลบบัญชี ระบบลบเวชระเบียนรายคนที่เชื่อมโยงกับบัญชี เก็บยอดรวมที่ไม่ระบุตัวตน และคงประวัติ audit หลังตัดตัวระบุที่เกี่ยวข้อง งานลบไฟล์โปรไฟล์ลองใหม่ได้จากงานประจำวันเมื่อระบบจัดเก็บไม่พร้อม
- ก่อนเปิดแชท AI ให้คณะยืนยันข้อกำหนดการเก็บและลบข้อมูลกับ KKU Gen รวมถึงขั้นตอนจัดการสำเนาสำรองของคณะ
