FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
# prisma generate อยู่ใน npm run build; schema + migrations อยู่ใน prisma/
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
# Prisma บน Alpine แย่งหน่วยความจำกันเมื่อมีหลายเธรด เครื่องหลายคอร์จึงยิ่งช้า (วัดด้วย scripts/load-test-faculty.sh)
ENV TOKIO_WORKER_THREADS=1
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
# สร้างโฟลเดอร์อัปโหลดและกำหนดเจ้าของเป็น node (uid/gid 1000) เพื่อให้ named volume ใหม่ใช้สิทธิ์เดียวกัน
# หมายเหตุ: หากอัปเกรดจากรุ่น root ให้ chown -R 1000:1000 บน volume เดิมหนึ่งครั้ง (ดู docs/docker-faculty.md / docs/docker-production.md)
RUN mkdir -p /app/uploads/site-media /app/uploads/profiles /app/uploads/activity-photos \
  && chown -R node:node /app/uploads
# dist/seed/admin-seed.js ถูกรวมจาก tsc แล้ว — รัน seed ด้วย node โดยไม่ต้องมี tsx
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
# อ่าน DATABASE_URL จาก Docker secret ก่อน migrate แล้วค่อยสตาร์ท API (ไม่ใช้ db push)
# Faculty/local Postgres: ถ้าไม่มี DIRECT_URL ให้ใช้ DATABASE_URL (Neon ถึงต้องแยก direct/pooler)
# การรัน prisma migrate deploy ตอนสตาร์ทปลอดภัยสำหรับ single-replica Compose; หากขยายหลาย replica ให้ตั้ง SKIP_PRISMA_MIGRATE=true และรัน migrate แยกก่อนปล่อยเวอร์ชัน
CMD ["sh","-c","set -e; if [ -n \"$DATABASE_URL_FILE\" ]; then if [ ! -f \"$DATABASE_URL_FILE\" ]; then echo \"DATABASE_URL_FILE not found: $DATABASE_URL_FILE\" >&2; exit 1; fi; DATABASE_URL=\"$(tr -d '\\r' < \"$DATABASE_URL_FILE\" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')\"; if [ -z \"$DATABASE_URL\" ]; then echo \"DATABASE_URL_FILE is empty: $DATABASE_URL_FILE\" >&2; exit 1; fi; export DATABASE_URL; fi; if [ -z \"$DATABASE_URL\" ]; then echo \"DATABASE_URL is required\" >&2; exit 1; fi; if [ -z \"$DIRECT_URL\" ]; then export DIRECT_URL=\"$DATABASE_URL\"; fi; node -e \"require('./dist/lib/startup-config').assertRequiredConfiguration()\"; if [ \"${SKIP_PRISMA_MIGRATE:-false}\" != \"true\" ]; then ./node_modules/.bin/prisma migrate deploy; fi; exec node dist/index.js"]
