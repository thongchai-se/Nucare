# postgres:15-alpine ไม่มี openssl ซึ่ง backup-loop.sh ใช้เข้ารหัสไฟล์สำรอง
FROM postgres:15-alpine
RUN apk add --no-cache openssl
