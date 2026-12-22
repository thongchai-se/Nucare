type Account = { identifier: string; password: string };
type SmokeSettings = { origin: string; student: Account; admin: Account; executive?: Account };

/** รับเฉพาะ HTTPS origin เดียวและตรวจให้แต่ละบทบาทใช้บัญชีทดสอบคนละบัญชี */
export function readSmokeSettings(env: NodeJS.ProcessEnv): SmokeSettings {
  const origin = env.NUCARE_STAGING_ORIGIN?.trim() || "";
  const url = URL.canParse(origin) ? new URL(origin) : null;
  if (!url || url.protocol !== "https:" || url.origin !== origin) {
    throw new Error("NUCARE_STAGING_ORIGIN must be an HTTPS origin without a path");
  }
  const readAccount = (role: "STUDENT" | "ADMIN" | "EXECUTIVE"): Account => {
    const identifier = env[`NUCARE_STAGING_${role}_IDENTIFIER`]?.trim();
    const password = env[`NUCARE_STAGING_${role}_PASSWORD`];
    if (!identifier || !password) throw new Error(`Missing staging fixture credentials for ${role}`);
    return { identifier, password };
  };
  const student = readAccount("STUDENT");
  const admin = readAccount("ADMIN");
  const executive = env.NUCARE_STAGING_EXECUTIVE_IDENTIFIER || env.NUCARE_STAGING_EXECUTIVE_PASSWORD
    ? readAccount("EXECUTIVE") : undefined;
  const identifiers = [student, admin, ...(executive ? [executive] : [])].map(({ identifier }) => identifier.toLowerCase());
  if (new Set(identifiers).size !== identifiers.length) {
    throw new Error("Staging smoke requires distinct fixture accounts");
  }
  return { origin, student, admin, executive };
}

function readSessionCookies(response: Response): string {
  const cookies = new Map<string, string>();
  for (const value of response.headers.getSetCookie()) {
    const [cookie, ...attributes] = value.split(";");
    const name = cookie.split("=", 1)[0];
    if (name !== "accessToken" && name !== "refreshToken") continue;
    const options = attributes.map((entry) => entry.trim().toLowerCase());
    if (
      !cookie.slice(name.length + 1) || !options.includes("secure") ||
      !options.includes("httponly") || !options.includes("samesite=lax") ||
      !options.includes("path=/") || options.some((entry) => entry.startsWith("domain=")) ||
      cookies.has(name)
    ) {
      throw new Error("Staging returned invalid session cookie attributes");
    }
    cookies.set(name, cookie);
  }
  if (cookies.size !== 2) throw new Error("Staging did not return both session cookies");
  return [...cookies.values()].join("; ");
}

const assertNoStore = (response: Response): void => {
  const directives = response.headers.get("cache-control")?.toLowerCase().split(",").map((part) => part.trim());
  if (!directives?.includes("no-store")) throw new Error("A private API response is missing Cache-Control: no-store");
};

/** ตรวจ HTTPS, session และค่าเริ่มต้นด้านข้อมูลอ่อนไหว โดยใช้เฉพาะบัญชี fixture */
export async function runFacultySmoke(settings: SmokeSettings, fetcher: typeof fetch = fetch): Promise<string[]> {
  const request = async (
    path: string, expected: number, options: { cookie?: string; body?: object } = {}
  ): Promise<Response> => {
    const response = await fetcher(settings.origin + path, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      method: options.body ? "POST" : "GET",
      headers: {
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.body ? { "Content-Type": "application/json", Origin: settings.origin } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    if (response.status !== expected) {
      throw new Error(`${path} returned ${response.status}, expected ${expected}`);
    }
    return response;
  };

  const readStatus = async (response: Response) => {
    try {
      return await response.json() as {
        ok?: boolean;
        code?: string;
        maintenanceEnabled?: boolean;
        studentAiChatEnabled?: boolean;
        executiveDetailsEnabled?: boolean;
        user?: { role?: string; mustChangePassword?: boolean } | null;
      };
    } catch {
      throw new Error("Staging response was not valid JSON");
    }
  };

  const home = await request("/", 200);
  const hsts = home.headers.get("strict-transport-security") ?? "";
  const maxAge = /(?:^|;)\s*max-age\s*=\s*(\d+)\s*(?:;|$)/i.exec(hsts)?.[1];
  if (!maxAge || Number(maxAge) <= 0) throw new Error("Staging HTTPS is missing an active HSTS policy");
  const redirect = await request("/student", 307);
  const location = redirect.headers.get("location");
  const login = location ? new URL(location, settings.origin) : null;
  if (login?.origin !== settings.origin || login.searchParams.get("auth") !== "login") {
    throw new Error("Student portal did not redirect to same-origin login");
  }
  if ((await readStatus(await request("/api/health", 200))).ok !== true) {
    throw new Error("API readiness check did not report ready");
  }
  const features = await readStatus(await request("/api/site-settings/public", 200));
  if (features.maintenanceEnabled !== false) {
    throw new Error("Staging must have maintenance mode off for authenticated smoke checks");
  }
  if (features.studentAiChatEnabled !== false || features.executiveDetailsEnabled !== false) {
    throw new Error("The baseline pilot requires AI chat and executive personal details to be disabled");
  }
  assertNoStore(await request("/api/student/dashboard", 401));

  const accounts: [string, Account, string][] = [
    ["STUDENT", settings.student, "/student"], ["ADMIN", settings.admin, "/admin"],
  ];
  if (settings.executive) accounts.push(["EXECUTIVE", settings.executive, "/executive"]);
  for (const [role, account, portal] of accounts) {
    let cookie = "";
    let logoutFailed = false;
    try {
      cookie = readSessionCookies(await request("/api/auth/login", 200, { body: account }));
      const sessionResponse = await request("/api/auth/session", 200, { cookie });
      assertNoStore(sessionResponse);
      const session = await readStatus(sessionResponse);
      if (session.user?.role !== role || session.user.mustChangePassword !== false) {
        throw new Error(`Invalid ${role} fixture role or temporary password`);
      }
      await request(portal, 200, { cookie });
      cookie = readSessionCookies(await request("/api/auth/refresh", 200, { cookie, body: {} }));
      assertNoStore(await request("/api/admin/system/health", role === "ADMIN" ? 200 : 403, { cookie }));
      if (role === "STUDENT") {
        assertNoStore(await request("/api/student/dashboard", 200, { cookie }));
        const ai = await request("/api/student/chat/personas", 403, { cookie });
        if ((await readStatus(ai)).code !== "FEATURE_DISABLED") throw new Error("AI chat is missing the server feature gate");
      } else if (role === "EXECUTIVE") {
        assertNoStore(await request("/api/executive/dashboard", 200, { cookie }));
        for (const path of ["/api/executive/students", "/api/executive/referrals"]) {
          const details = await request(path, 403, { cookie });
          if ((await readStatus(details)).code !== "FEATURE_DISABLED") throw new Error("Executive details are missing the server feature gate");
        }
      }
    } finally {
      if (cookie) {
        await request("/api/auth/logout", 200, { cookie, body: {} }).catch(() => { logoutFailed = true; });
      }
    }
    if (logoutFailed) throw new Error(`Failed to close the ${role} fixture session`);
  }
  return [
    "HTTPS, HSTS and same-origin redirect",
    "API and database readiness",
    "Secure cookies, non-cacheable sessions, refresh and role checks",
    settings.executive ? "Default privacy flags and both API feature gates" : "Default privacy flags and the student AI API feature gate",
  ];
}

if (require.main === module) {
  Promise.resolve()
    .then(() => runFacultySmoke(readSmokeSettings(process.env)))
    .then((checks) => checks.forEach((check) => console.log(`PASS ${check}`)))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Faculty staging smoke failed");
      process.exitCode = 1;
    });
}
