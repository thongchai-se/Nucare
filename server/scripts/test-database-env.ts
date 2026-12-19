/** จำกัดงานเขียนทดสอบให้ชี้ PostgreSQL ในเครื่องและฐาน nucare_test เดียวกัน */
export function validateTestDatabaseEnvironment(env: NodeJS.ProcessEnv): void {
  const parse = (name: string, raw: string | undefined) => {
    const url = raw && URL.canParse(raw) ? new URL(raw) : null;
    if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "5433" ||
      url.pathname !== "/nucare_test" || url.hash ||
      [...url.searchParams].some(([key, value]) => key !== "schema" || value !== "public")) {
      throw new Error(`${name} must point to local PostgreSQL nucare_test on port 5433`);
    }
    return url;
  };
  const database = parse("DATABASE_URL", env.DATABASE_URL);
  if (env.DIRECT_URL?.trim()) parse("DIRECT_URL", env.DIRECT_URL);
  env.DIRECT_URL = database.toString();
}
