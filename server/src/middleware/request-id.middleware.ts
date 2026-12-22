import type { NextFunction, Request, Response } from "express";
import { resolveRequestId, runWithRequestContext } from "../lib/request-context";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export const REQUEST_ID_HEADER = "X-Request-Id";

/** แนบ requestId ให้คำขอและส่งคืนใน header X-Request-Id พร้อมเปิดบริบทสำหรับ logger/audit */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get(REQUEST_ID_HEADER);
  const requestId = resolveRequestId(incoming);
  req.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);

  runWithRequestContext(requestId, () => {
    next();
  });
}
