import type { Role } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";

type FakeRequest = { role: Role; userId?: string; body?: unknown; params?: Record<string, string>; query?: Record<string, unknown> };

/** เรียก controller โดยไม่เปิดเซิร์ฟเวอร์ คืนสถานะ เนื้อหา หัวข้อ และข้อผิดพลาดที่ส่งต่อให้ next */
export async function callHandler(handler: RequestHandler | ((...args: any[]) => unknown), input: FakeRequest) {
  const result = { status: 200, body: undefined as any, headers: {} as Record<string, string>, error: undefined as unknown };
  const header = (name: string, value: string) => { result.headers[name.toLowerCase()] = value; return res; };
  const res: any = {
    status: (code: number) => { result.status = code; return res; },
    json: (body: unknown) => { result.body = body; return res; },
    send: (body: unknown) => { result.body = body; return res; },
    set: header, setHeader: header,
  };
  const req = {
    user: { userId: input.userId ?? "actor", role: input.role, roles: [input.role] },
    body: input.body ?? {}, params: input.params ?? {}, query: input.query ?? {},
    headers: {}, ip: "127.0.0.1", socket: {}, get: () => undefined, header: () => undefined,
  };
  await handler(req as unknown as Request, res as Response, (error?: unknown) => { result.error = error; });
  return result;
}
