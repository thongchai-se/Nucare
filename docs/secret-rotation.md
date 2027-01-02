# คู่มือหมุนเวียน Secret สำหรับงานประจำ

สำหรับผู้ดูแลระบบคณะ ใช้เมื่อถึงรอบเปลี่ยน credential, บุคลากรพ้นหน้าที่ หรือสงสัยว่า secret รั่ว ทำงานจากโฟลเดอร์ deploy ที่มี `.env.faculty` และ `docker-compose.faculty.yml` คำสั่งตัวอย่างนี้ใช้ Compose คณะ; หากใช้ production ให้เปลี่ยนเป็น `.env.production` และ `docker-compose.prod.yml` ตรวจไฟล์ `.env.*.example` และ Compose ที่ใช้งานจริงก่อนเริ่ม

## 1. หลักปฏิบัติ

1. กำหนดผู้ปฏิบัติและผู้ตรวจทาน แบ่งงานให้มีผู้ตรวจผลโดยไม่ส่ง secret ผ่านแชตหรือ ticket
2. จำกัดสิทธิ์ไฟล์ secret (`chmod 600`) และไดเรกทอรี (`chmod 700`) และอย่า commit, แนบ log หรือพิมพ์ค่าลับลงหน้าจอที่บันทึกไว้
3. ก่อนหมุนเวียน ให้สำรองฐานข้อมูลและไฟล์ upload ตาม [คู่มือสำรองและกู้คืน](faculty-backup-runbook.md) และเก็บสำเนา `field_encryption_keys.txt` แยกในคลังที่ปลอดภัย
4. ระบุ Compose override ที่ใช้งานจริง. ตัวอย่างหลัก:

   ```bash
   COMPOSE="docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml"
   ```

   ถ้าใช้ SMTP หรือ AI ให้เพิ่ม `-f docker-compose.faculty.smtp.yml` และ/หรือ `-f docker-compose.faculty.ai.yml` ในตัวแปร `COMPOSE` ก่อนใช้

## 2. JWT access และ refresh secret

ไฟล์ค่าเริ่มต้นจาก `.env.faculty.example` คือ `secrets/jwt_access_secret.txt` และ `secrets/jwt_refresh_secret.txt` หาก `.env.faculty` ชี้ `NUCARE_*_SECRET_FILE` ไปยังตำแหน่งอื่น ให้ใช้ path นั้นแทน สร้างค่าใหม่แยกกัน:

```bash
umask 077
openssl rand -base64 48 | tr -d '\n' > secrets/jwt_access_secret.txt.new
openssl rand -base64 48 | tr -d '\n' > secrets/jwt_refresh_secret.txt.new
chmod 600 secrets/jwt_access_secret.txt.new secrets/jwt_refresh_secret.txt.new
mv secrets/jwt_access_secret.txt.new secrets/jwt_access_secret.txt
mv secrets/jwt_refresh_secret.txt.new secrets/jwt_refresh_secret.txt
$COMPOSE up -d --force-recreate server
$COMPOSE ps server
```

เปลี่ยนทั้งสองไฟล์เป็นคนละค่า การหมุน JWT ทำให้ผู้ใช้ทุกคนต้องลงชื่อเข้าใช้ใหม่ ตรวจ health และทดสอบ login หลัง recreate

## 3. FIELD_ENCRYPTION_KEYS

ระบบเขียนด้วย key ตัวแรกใน keyring และต้องเก็บ key เก่าไว้เพื่ออ่านข้อความที่เข้ารหัสด้วย key นั้น กุญแจหายหรือถูกลบก่อนย้ายข้อมูลครบจะทำให้ข้อมูลสูญหายถาวร สำรอง keyring แยกจากเครื่องและควบคุมสิทธิ์ก่อนแก้ไข

สร้าง key ใหม่รูปแบบ `keyId:base64` (key ต้องมี 32 bytes):

```bash
node -e "console.log('k2:'+require('crypto').randomBytes(32).toString('base64'))"
```

แก้ `secrets/field_encryption_keys.txt` ให้บรรทัดมี key ใหม่ก่อนและ key เก่าไว้ต่อท้าย โดยคั่นด้วย comma, เช่น `k2:<base64>,k1:<base64>`; ใช้ค่าจริงที่สร้างไว้แทน placeholder ในตัวอย่างนี้. เก็บไฟล์ชั่วคราวแบบจำกัดสิทธิ์แล้วแทนที่ไฟล์จริง:

```bash
umask 077
${EDITOR:-vi} secrets/field_encryption_keys.txt.new
chmod 600 secrets/field_encryption_keys.txt.new
mv secrets/field_encryption_keys.txt.new secrets/field_encryption_keys.txt
$COMPOSE up -d --force-recreate server
$COMPOSE ps server
```

ตรวจว่า API พร้อม แล้ว backfill ค่าข้อความเดิมให้เข้ารหัสด้วย key ใหม่ จาก root repository:

```bash
cd server
npm run fields:encrypt
cd ..
```

หรือภายใน server container ซึ่ง image production คอมไพล์สคริปต์ไว้แล้ว:

```bash
$COMPOSE exec server node dist/lib/field-encryption-backfill.js
```

ตรวจทุกคอลัมน์ที่กำหนดไว้ใน `server/src/lib/prisma-field-encryption.ts` ว่าไม่มี ciphertext ของ key เก่าเหลืออยู่ ตัวอย่างตรวจ `EmergencyCase.summary` เมื่อยืนยันว่า ID เก่าคือ `k1`:

```sql
SELECT count(*)
FROM "EmergencyCase"
WHERE "summary" LIKE 'enc:v1:k1:%';
```

ผลต้องเป็น `0` สำหรับ **ทุกฟิลด์ที่เข้ารหัส** ก่อนลบ key เก่า หากยังมีแถว ให้คง key เก่าไว้ ตรวจ log ของ backfill และรันซ้ำจนตรวจครบ ในกรณีมีการเขียนข้อมูลระหว่างงาน ให้ backfill ซ้ำและยืนยันผลอีกครั้งก่อนถอด key เก่าออก เก็บสำเนา key เก่าไว้อย่างปลอดภัยตามนโยบายสำรองข้อมูล

## 4. รหัสผ่าน PostgreSQL

Compose คณะใช้ `secrets/postgres_password.txt` สำหรับ `POSTGRES_PASSWORD_FILE` และ `secrets/database_url.txt` สำหรับ `DATABASE_URL_FILE` อย่าเปลี่ยน secret file อย่างเดียว เพราะไม่ได้เปลี่ยนรหัสของ role ใน PostgreSQL ที่สร้างไปแล้ว ให้เลือกช่วงปิดปรับปรุงและเตรียมรหัสใหม่ที่ปลอดภัยต่อ URL (ตัวอย่างใช้ hex):

```bash
umask 077
openssl rand -hex 32 | tr -d '\n' > secrets/postgres_password.txt.new
chmod 600 secrets/postgres_password.txt.new
```

1. เข้าฐานด้วยบัญชีผู้ดูแลที่ได้รับอนุญาต แล้วเปลี่ยนรหัสของ role ที่แอปใช้ คำสั่ง SQL นี้เป็น template: แทน `nucare` และรหัสผ่านด้วยค่าจริงอย่างปลอดภัย ห้ามใส่ secret จริงใน shell history หรือเอกสาร:

   ```sql
   ALTER USER nucare WITH PASSWORD '<รหัสผ่านใหม่>';
   ```

2. เมื่อตั้งรหัสผ่านใน secret file เสร็จแล้ว ให้สร้าง `database_url.txt.new` ที่มี URL เดิมแต่ใช้รหัสผ่านใหม่ โดย host/ชื่อฐานต้องตรงกับ deployment (Compose คณะปกติใช้ `db:5432/nucare`):

   ```text
   postgresql://nucare:<รหัสผ่านใหม่>@db:5432/nucare?schema=public
   ```

3. ตั้งสิทธิ์ `600` แล้วแทนที่ไฟล์ทั้งสองอย่างปลอดภัย:

   ```bash
   chmod 600 secrets/postgres_password.txt.new secrets/database_url.txt.new
   mv secrets/postgres_password.txt.new secrets/postgres_password.txt
   mv secrets/database_url.txt.new secrets/database_url.txt
   $COMPOSE up -d --force-recreate server db
   $COMPOSE ps
   $COMPOSE logs --tail=100 server db
   ```

ตรวจ health และการเชื่อมต่อของ API หลัง restart ก่อนปิดงาน ปรับ path ตามที่กำหนดใน `.env.faculty` หากใช้โฟลเดอร์ Faculty แยก

## 5. SMTP password

เมื่อเปิด SMTP ให้หมุนรหัสผ่านที่ผู้ให้บริการอีเมลก่อน แล้วอัปเดตไฟล์ที่ `NUCARE_SMTP_PASSWORD_SECRET_FILE` ชี้อยู่ (ค่าเริ่มต้น `secrets/smtp_password.txt`) ตั้งสิทธิ์ `600` และ recreate server ด้วย Compose override SMTP:

```bash
COMPOSE="docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.smtp.yml"
$COMPOSE up -d --force-recreate server
$COMPOSE logs --tail=100 server
```

ส่งอีเมลทดสอบไปยังกล่องที่ได้รับอนุญาต และยืนยันว่าไม่แสดง credential ใน log

## 6. AI API key

หมุน/เพิกถอน API key ที่ผู้ให้บริการ AI ออกให้ ถ้าตั้ง key จากหน้าเว็บ ให้ใส่ key ใหม่ที่หน้า Admin → ตั้งค่าระบบ → แชท AI แล้วกด "บันทึก" มีผลทันที ถ้าใช้ไฟล์ ให้แทนค่าไฟล์ที่ `NUCARE_AI_API_KEY_SECRET_FILE` ชี้อยู่ (ค่าเริ่มต้น `secrets/ai_api_key.txt`) ตั้งสิทธิ์ `600` และ recreate ด้วย AI override:

```bash
COMPOSE="docker compose -p nucare --env-file .env.faculty -f docker-compose.faculty.yml -f docker-compose.faculty.ai.yml"
$COMPOSE up -d --force-recreate server
$COMPOSE logs --tail=100 server
```

ทดสอบเฉพาะการเรียกที่คณะอนุมัติและตรวจว่า provider ใช้ key ใหม่ได้ หากสงสัยว่าผู้ให้บริการเปิดเผยข้อมูล ให้จัดเป็นเหตุการณ์ตาม [คู่มือรับมือเหตุ](incident-response.md) และประเมินข้อมูลที่ส่งออกไป

## 7. Sentry DSN และ alert webhook

`SENTRY_DSN` และ `ALERT_WEBHOOK_URL` อยู่ใน `.env.faculty` ตามตัวอย่าง environment ให้สร้าง DSN/URL ใหม่หรือเพิกถอนค่าเก่าที่ระบบผู้ให้บริการก่อน แล้วแก้ค่าในไฟล์ environment บนเครื่อง ตั้งสิทธิ์ไฟล์ให้เหมาะสม จากนั้น recreate server:

```bash
chmod 600 .env.faculty
$COMPOSE up -d --force-recreate server
$COMPOSE logs --tail=100 server
```

ตรวจการตั้งค่าและการรับแจ้งเตือนด้วย event ทดสอบที่ไม่มีข้อมูลจริงอ่อนไหว หากไม่มีการใช้ Sentry หรือ webhook ให้ปล่อยค่าว่างไว้ตามเดิม

## 8. รอบหมุนเวียนและรายการตรวจ

กำหนดรอบทบทวน secret ทุก **6–12 เดือน** ตามนโยบายคณะ และหมุนทันทีเมื่อบุคลากรที่เข้าถึง secret พ้นหน้าที่ (หลังเพิกถอนสิทธิ์แล้ว), สงสัยว่ามีการรั่วไหล, อุปกรณ์สูญหาย หรือพบการเข้าถึงผิดปกติ

- [ ] ระบุผู้ปฏิบัติ ผู้ตรวจทาน และช่วงเวลาบำรุงรักษา
- [ ] ตรวจชื่อไฟล์/path จาก `.env.faculty` และ Compose ที่ใช้งานจริง
- [ ] สำรองฐานข้อมูล/ไฟล์ upload และกุญแจเข้ารหัสไว้คนละตำแหน่งที่ปลอดภัย
- [ ] เปลี่ยนหรือเพิกถอนค่าเดิมที่ต้นทางเมื่อเป็น credential ของผู้ให้บริการ
- [ ] เขียนค่าใหม่ลงไฟล์ที่ถูกต้อง ตั้งสิทธิ์ และตรวจว่าไม่ถูก commit
- [ ] Recreate service ที่เกี่ยวข้องด้วย Compose และตรวจสถานะ/log โดยไม่เปิดเผย secret
- [ ] ทดสอบ login, API health และการเชื่อมต่อบริการที่เกี่ยวข้อง
- [ ] สำหรับ key เข้ารหัส ตรวจครบทุกฟิลด์ว่าไม่มี prefix ของ key เก่า ก่อนนำ key เก่าออก
- [ ] บันทึกวัน ผู้ดำเนินการ ผู้ตรวจทาน และผลการตรวจในทะเบียนที่จำกัดสิทธิ์
- [ ] ทำลายสำเนาเก่าตามนโยบายเมื่อยืนยันว่าไม่ต้องใช้เพื่อกู้ข้อมูลแล้ว
