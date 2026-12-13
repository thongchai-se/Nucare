FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
# เฉพาะค่า public / proxy ภายใน — ห้ามส่ง secret หรือ API key เข้า ARG/ENV ชุดนี้
ARG NEXT_PUBLIC_API_URL=
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_PDPA_CONTACT_EMAIL=
ARG NUCARE_API_PROXY_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_PDPA_CONTACT_EMAIL=$NEXT_PUBLIC_PDPA_CONTACT_EMAIL
ENV NUCARE_API_PROXY_URL=$NUCARE_API_PROXY_URL
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# rewrite /api/* ถูก bake ตอน build; ค่านี้คงไว้ให้ runtime สอดคล้องกับ faculty compose
ARG NUCARE_API_PROXY_URL=
ENV NUCARE_API_PROXY_URL=$NUCARE_API_PROXY_URL
COPY --from=builder /app ./
# ให้สิทธิ์เขียนเฉพาะแคชของ Next.js สำหรับผู้ใช้ non-root node (uid 1000)
RUN mkdir -p /app/.next/cache && chown -R node:node /app/.next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/',{signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
# รัน node โดยตรงแทน npm run start เพื่อให้ SIGTERM ถึงโปรเซส Next.js ทันที
CMD ["node", "./node_modules/next/dist/bin/next", "start"]
