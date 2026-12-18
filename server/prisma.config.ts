import { readEnv } from "./src/lib/env";
import { defineConfig } from "prisma/config";

const databaseUrl = readEnv("DATABASE_URL");
const directUrl = readEnv("DIRECT_URL");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    // Local/dev: tsx. Production image: ใช้ `npm run prisma:seed` (node dist/...)
    seed: "tsx src/seed/admin-seed.ts",
  },
  ...(databaseUrl
    ? {
        engine: "classic" as const,
        datasource: {
          url: databaseUrl,
          ...(directUrl ? { directUrl } : {}),
        },
      }
    : {}),
});
