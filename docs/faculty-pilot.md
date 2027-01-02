# เกณฑ์เปิด pilot ของ NUCare

เป้าหมายคือ [Faculty Compose](../docker-compose.faculty.yml) ผ่าน HTTPS และ same-origin API ใช้ฐานทดสอบกับบัญชีจำลองจนผ่านการตรวจด้านล่าง จากนั้นผู้รับผิดชอบของคณะเป็นผู้ตัดสินใจเปิดให้กลุ่มที่กำหนด

## สถานะ ณ 24 พฤศจิกายน 2569

ประเมินความพร้อมที่ **89 จาก 97 คะแนน หรือ 91.75/100** เพิ่มจาก 86/97 หลังปิดปัญหาการจัดการ Admin พร้อมกันและการบันทึกผลแบบประเมินกับการแจ้งเตือน สถานะเปิดใช้งานคือ **รอผล GitHub Actions, staging และการอนุมัติขอบเขต pilot จากคณะ**

ขอบเขตการประเมินรอบนี้เว้น SOS เพราะรอข้อตกลงกับคณะ หมวดการปฏิบัติงานเดิมมีส่วนของ SOS 3 คะแนน แบ่งเป็น 2 คะแนนจากการซ้อมในเครื่อง และ 1 คะแนนสำหรับการยืนยันเวรกับช่องทางสำรอง จึงปรับหมวดนี้จาก 7/10 เป็น 5/7 แล้วคำนวณคะแนนรวมด้วย `89 ÷ 97 × 100`

| ด้าน | คะแนน | หลักฐานและส่วนที่รอยืนยัน |
|---|---:|---|
| Build และชุดทดสอบ | 19/20 | Build ทั้งสองฝั่ง, unit tests 611 กรณี, GHQ-28 SQA 13 กรณี และ core integration บน PostgreSQL แยกผ่าน ตรวจ migration ครบ 32 รายการ รอผล GitHub Actions |
| Flow สำคัญและสิทธิ์ | 25/25 | ทดสอบยืนยันว่าคำขอจัดการบัญชีพร้อมกันเหลือ Admin ใช้งานได้หนึ่งบัญชี เมื่อเขียน audit ของแบบประเมินล้มเหลว ระบบย้อนกลับคำตอบและ alert แล้วส่งใหม่ได้โดยไม่มีรายการซ้ำ ผลระดับสูงใช้ผู้รับสำรองเมื่อที่ปรึกษาถูกระงับ รายงานเคสส่งต่อแบ่งหน้าและค้นหาเคสได้ครบจากข้อมูลจำลอง 301 รายการ |
| Deploy และ HTTPS | 21/25 | รัน Faculty Compose ชุดเดียวกับ CI ในเครื่องผ่าน รวมการฟื้นตัวของ Next.js หลัง API หยุดและการคงข้อมูลใน volume HTTPS smoke แยกยืนยัน HSTS และ `no-store` แล้ว รอผลตรวจบน staging ของคณะ |
| สำรองและกู้คืน | 19/20 | ซ้อมกู้ dump และไฟล์สื่อจำลองใน PostgreSQL container แยก พบไฟล์ที่ฐานอ้างถึงครบ รอทดสอบกับชุดสำรองของ staging |
| การปฏิบัติงานและข้อมูลอ่อนไหว | 5/7 | ปิดข้อมูลรายบุคคลของผู้บริหารและ AI chat ในค่าเริ่มต้น production รอคณะยืนยันขอบเขตข้อมูลและบทบาท 1 คะแนน และรายชื่อกลุ่ม pilot 1 คะแนน |

Docker ใช้ Node.js 22 ให้ตรงกับ CI และ workflow ใช้ `npm audit --audit-level=high` ครอบคลุมแพ็กเกจ runtime, build, lint และ test

คะแนนที่ยังขาด 8 คะแนนมาจากผล GitHub Actions 1, ผลตรวจ HTTPS และ flow สำคัญบน staging 4, การกู้ชุดสำรองจาก staging 1 และการยืนยันขอบเขตข้อมูลกับกลุ่ม pilot โดยคณะ 2

รัน `bash scripts/test-faculty-compose.sh` เพื่อทำซ้ำชุดตรวจเดียวกับ CI สคริปต์สร้างโปรเจกต์ Docker แยกพร้อมข้อมูลสังเคราะห์ แล้วลบทรัพยากรของโปรเจกต์ทดสอบเมื่อจบ

## 1. ตั้ง staging แยกจากระบบที่ใช้งาน

สร้าง `.env.faculty.staging` จาก `.env.faculty.example` แล้วตั้งค่าต่อไปนี้

| ค่า | ตั้งบน staging |
|---|---|
| `NUCARE_RESOURCE_PREFIX` | `nucare-staging` สำหรับชื่อ container, network และ volume |
| `NUCARE_CLIENT_PORT` | `189` บน loopback ตั้ง reverse proxy ให้ชี้พอร์ตนี้ |
| `NUCARE_PUBLIC_APP_ORIGIN` | HTTPS origin ของ staging ที่คณะจัดให้ ใช้ใบรับรองที่เครื่องทดสอบเชื่อถือ |
| `NUCARE_CLIENT_ORIGIN` | ใช้ค่าเริ่มต้นจาก public origin หรือตั้ง allowlist ให้ตรงกับ HTTPS origin |
| `NUCARE_POSTGRES_DB`, `NUCARE_POSTGRES_USER` | ชื่อฐานและบัญชีแยกสำหรับ staging |
| `*_SECRET_FILE` และ `NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE` | ชี้ไปไฟล์ staging โดยเฉพาะ ใช้ JWT secrets, รหัส DB และ Admin แยกจากระบบจริง |
| `NUCARE_EMAIL_PROVIDER` | เริ่มที่ `console` หากทดสอบ SMTP ให้ใช้ [SMTP override](docker-faculty.md#เมื่อ-smtp-ของคณะพร้อม) และกล่องทดสอบ |
| `NUCARE_TRUST_PROXY_HOPS` | ค่าเริ่มต้น `1` สำหรับ Next ที่ส่งต่อ IP จาก HTTPS proxy ตาม [คู่มือคณะ](docker-faculty.md#8-เปิดบริการผ่าน-https) ตรวจว่าแต่ละ IP มีโควตาเข้าสู่ระบบแยกกัน |
| `NUCARE_EXECUTIVE_DETAILS_ENABLED` | ใช้ `false` สำหรับ pilot พื้นฐาน เปิดข้อมูลรายบุคคลหลังคณะอนุมัติขอบเขตและบทบาท |
| `NUCARE_STUDENT_AI_CHAT_ENABLED` | ใช้ `false` สำหรับ pilot พื้นฐาน ให้คณะยืนยันการส่งข้อความและบริบทที่จำเป็นไปยังผู้ให้บริการก่อนเปิดจากหน้า Admin → ตั้งค่าระบบ → แชท AI ค่าที่ตั้งจากหน้าเว็บใช้แทนค่านี้ |

ตั้ง public origin, พอร์ต และ secrets ให้ครบก่อนรัน

Preflight ใช้ตัวอ่านไฟล์ env ของ Docker Compose ตรวจ URL ฐานให้ตรงกับชื่อฐานและบัญชี staging บน `db:5432` รองรับ URL มาตรฐานตามตัวอย่างพร้อม `?schema=public` เมื่อมี `.env.faculty` บนเครื่องเดียวกัน จะตรวจเพิ่มว่า origin, พอร์ต, ชื่อฐาน, บัญชีฐาน และพาธ secrets แยกจาก production พร้อมเทียบเนื้อหาเฉพาะไฟล์ที่อ่านได้ ถ้าไฟล์ production อยู่ที่พาธอื่นบนเครื่องเดียวกัน ให้กำหนด `FACULTY_PRODUCTION_ENV_FILE` สำหรับ preflight

```bash
ENV_FILE=.env.faculty.staging bash scripts/check-faculty-deploy.sh
docker compose -p nucare-staging --env-file .env.faculty.staging -f docker-compose.faculty.yml up -d --build --wait
```

ใช้ project และไฟล์ staging ข้างต้นทุกครั้งที่ทำงานกับ staging หลังเริ่มระบบให้สร้างแอดมินและบัญชีจำลองอย่างน้อยนักศึกษาและทีมสุขภาพจิตตาม [คู่มือคณะ](docker-faculty.md) รหัสของบัญชีจำลองเป็นไปตามรูปแบบในหน้าตั้งค่าระบบ

## 2. พิสูจน์ flow สำคัญก่อนใช้ข้อมูลจริง

รัน HTTPS smoke จากเครื่องที่เข้า staging ได้ ใช้ Node 22 และ dependencies ใน `server/` ตั้งตัวแปรด้านล่างด้วยบัญชีสังเคราะห์ เก็บรหัสผ่านจาก prompt หรือระบบจัดการ secrets

```bash
export NUCARE_STAGING_ORIGIN=https://staging.example.org
read -r -p 'Student identifier: ' NUCARE_STAGING_STUDENT_IDENTIFIER
read -r -s -p 'Student password: ' NUCARE_STAGING_STUDENT_PASSWORD; printf '\n'
read -r -p 'Admin identifier: ' NUCARE_STAGING_ADMIN_IDENTIFIER
read -r -s -p 'Admin password: ' NUCARE_STAGING_ADMIN_PASSWORD; printf '\n'
export NUCARE_STAGING_STUDENT_IDENTIFIER NUCARE_STAGING_STUDENT_PASSWORD
export NUCARE_STAGING_ADMIN_IDENTIFIER NUCARE_STAGING_ADMIN_PASSWORD
npm --prefix server run pilot:smoke
unset NUCARE_STAGING_STUDENT_PASSWORD NUCARE_STAGING_ADMIN_PASSWORD NUCARE_STAGING_EXECUTIVE_PASSWORD
```

Smoke สำหรับ pilot พื้นฐานตรวจ HTTPS และ HSTS, DB readiness, คุกกี้, `Cache-Control: no-store` ของ API ส่วนตัว, login, refresh และสิทธิ์ Admin/Student รวมถึงตรวจว่า AI chat และข้อมูลรายบุคคลของผู้บริหารปิดอยู่ แล้วเรียก API ของ AI chat เพื่อยืนยันการปิดฝั่งเซิร์ฟเวอร์

เมื่อมีบัญชีผู้บริหารจำลอง ให้ระบุ `NUCARE_STAGING_EXECUTIVE_IDENTIFIER` และ `NUCARE_STAGING_EXECUTIVE_PASSWORD` คู่กันเพื่อให้ smoke ตรวจว่า API ภาพรวมเปิดได้ ส่วนรายการบุคคลและเคสส่งต่อถูกปิดตามค่าเริ่มต้น เก็บรหัสผ่านผ่าน prompt หรือระบบจัดการ secrets เช่นเดียวกับบัญชีทดสอบอื่น

ทดสอบขั้นตอนด้านล่างต่อด้วยบัญชีจำลอง และบันทึกผลพร้อม commit, เวลา, สภาพแวดล้อมและผู้ทดสอบ

| Flow | หลักฐานที่ต้องได้จาก staging |
|---|---|
| การปิดบัญชี | บัญชีจำลองที่มีประวัติถูกปฏิเสธการลบ ปิดใช้งานบัญชีแล้วข้อมูลเดิมยังอ่านได้ตามสิทธิ์ |
| ทะเบียน | เปลี่ยนหน้าและใช้ตัวกรองสถานะ ชั้นปี และบทบาทเสริมด้วยบัญชีจำลอง ตรวจยอดรวมบนหน้าแอดมินจากฐานข้อมูล |
| เซสชันและนัดหมาย | เปิดบัญชีนิสิตเดียวกันสองแท็บ ทดสอบต่ออายุเซสชันพร้อมกัน จากนั้นลองส่งคำขอนัดพร้อมกันและตรวจว่ามีเคสกับแจ้งเตือนอย่างละหนึ่ง |
| ข้อมูลอ่อนไหว | ผู้บริหารเปิดหน้ารวมได้ ลอง URL หน้ารายบุคคลและ AI โดยตรงเพื่อตรวจว่า API ปฏิเสธตามค่าเริ่มต้น |
| แบบประเมินและส่งต่อ | Admin เผยแพร่เวอร์ชันและเปิดรอบ นักศึกษาตอบ ที่ปรึกษาเห็นเคสในขอบเขต ผู้รับปลายทางรับและปิดเคสได้ |
| อีเมล | ถ้าเปิด SMTP ต้องมีผลรับจริงในกล่องทดสอบ ถ้าเริ่มด้วย console ให้ผู้ปฏิบัติยอมรับการใช้แจ้งเตือนในแอปและตรวจคิวตามรอบ |
| Backup/restore | กู้ dump ใน container ชั่วคราว ตรวจจำนวนและความสัมพันธ์ของข้อมูล แล้วตรวจไฟล์สื่อจากชุดสำรองเดียวกัน บันทึกเวลาที่ใช้และช่วงข้อมูลล่าสุดที่กู้ได้ |

## 3. ตัดสินใจเปิด pilot

เปิดตามขอบเขตที่ประเมินเมื่อมีผล staging ตามข้อ 2 และคณะยืนยันรายชื่อผู้ใช้ บทบาท และขอบเขตการเข้าถึงข้อมูลสุขภาวะรายบุคคล เริ่มจากกลุ่มที่อนุมัติไว้และบันทึกเหตุขัดข้องก่อนขยาย หากข้อมูลสำคัญมีปัญหา ให้พักการเพิ่มผู้ใช้ระหว่างแก้ตาม [คู่มือกู้คืน](faculty-backup-runbook.md)

บันทึกหลักฐานการเปิด pilot ผูกกับ commit เดียวกับที่นำขึ้น staging และเก็บผลสรุปจากบัญชีจำลอง

| ผู้ตรวจ | หลักฐานที่ใช้อนุมัติ |
|---|---|
| ทีมพัฒนา | ลิงก์ GitHub Actions ที่ผ่านของ commit ที่จะ deploy |
| ผู้ดูแล staging | HTTPS origin และผล smoke, แบบประเมิน, ส่งต่อ และ SMTP ตามค่าใช้งานจริง |
| ผู้รับผิดชอบกู้คืน | รหัสอ้างอิงชุดสำรอง ผลตรวจฐานและไฟล์สื่อ เวลาที่ใช้กู้ และจุดเวลาของข้อมูลที่กู้ได้ |
| คณะ | ขอบเขตการเข้าถึงข้อมูล บทบาทที่อนุมัติ และรายชื่อกลุ่ม pilot |

ขอบเขตปัจจุบันของช่องทางช่วยเหลือด่วนคือแสดงเบอร์สายด่วนและให้กดโทรจากหน้าเว็บ ระบบปิดรับเคส SOS ใหม่ผ่านเว็บแล้ว ทีมสุขภาพจิตยังดำเนินการกับเคสที่บันทึกไว้ก่อนหน้านี้ได้

