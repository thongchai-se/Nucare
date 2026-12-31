# Secrets Directory

เก็บไฟล์ secret จริงบนเซิร์ฟเวอร์ใน `secrets/` ซึ่ง Git ตั้งให้ละเว้น
ไฟล์ใน `secrets/examples/` ใช้ดูรูปแบบเท่านั้น ระบบ production จะปฏิเสธ path และค่า JWT จากไฟล์ตัวอย่าง

## สร้างไฟล์สำหรับ Production หรือ Faculty

จากโฟลเดอร์หลักของโปรเจกต์ สร้าง JWT access และ refresh โดยสุ่มแยกกัน คำสั่งนี้ป้องกันการเขียนทับไฟล์เดิม

```bash
(
  umask 077
  set -o noclobber
  mkdir -p secrets
  openssl rand -base64 48 > secrets/jwt_access_secret.txt
  openssl rand -base64 48 > secrets/jwt_refresh_secret.txt
)
```

สร้างไฟล์ที่เหลือด้วยสิทธิ์ `600` แล้วใส่ค่าจากระบบจริง

- `postgres_password.txt` ใช้รหัสผ่านของ PostgreSQL ที่ใช้งานอยู่ หรือสร้างรหัสสำหรับฐานใหม่ด้วย `openssl rand -hex 32`
- `database_url.txt` ใช้รูปแบบ `postgresql://USER:PASSWORD@db:5432/DB?schema=public` โดยใช้ชื่อผู้ใช้ ฐานข้อมูล และรหัสผ่านที่ตรงกับ PostgreSQL และเข้ารหัสอักขระพิเศษในรหัสผ่านตามรูปแบบ URL
- `smtp_password.txt` ใช้รหัสผ่านจากผู้ให้บริการ SMTP สำหรับ Production และ Faculty ที่เปิด SMTP
- `oidc_client_secret.txt` ใช้ Client secret จาก SSO ของมหาวิทยาลัยสำหรับ Faculty ที่เปิด SSO
- `ai_api_key.txt` ใช้ API key จาก KKU Gen AI สำหรับ Production และ Faculty ที่เปิด AI chat
- `admin_seed_password.txt` ใช้รหัสตั้งต้นของผู้ดูแลสำหรับ Faculty
- `backup_passphrase.txt` ใช้เข้ารหัสไฟล์สำรองของ Faculty สร้างด้วย `openssl rand -hex 32` ถ้าหายจะเปิดไฟล์สำรองไม่ได้ ให้เก็บสำเนาไว้นอกเครื่อง

ตั้งค่า `NUCARE_*_SECRET_FILE` ใน `.env.production` หรือ `.env.faculty` ให้ชี้ไปที่ไฟล์จริงตามไฟล์ `.env.*.example` หาก Faculty เดิมใช้ `secrets/faculty/` ให้ระบุ path เดิมโดยตรง รวมถึง `NUCARE_ADMIN_SEED_PASSWORD_SECRET_FILE` หากรันหลาย deployment บนโฮสต์เดียวกัน ให้แยกโฟลเดอร์และใช้ JWT คนละชุดในแต่ละ deployment

หากเคยใช้ JWT ตัวอย่าง ให้แทนที่ทั้งสองไฟล์ด้วยค่าที่สุ่มใหม่ก่อน deploy ผู้ใช้ต้องเข้าสู่ระบบใหม่หลังเปลี่ยน JWT secret
