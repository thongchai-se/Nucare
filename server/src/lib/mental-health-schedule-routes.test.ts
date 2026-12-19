import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mentalHealthRoutes from "../routes/mental-health.routes";
import studentRoutes from "../routes/student.routes";
import advisorRoutes from "../routes/advisor.routes";

type Layer = {
  route?: {
    path?: string;
    methods?: Record<string, boolean>;
  };
};

/** ดึง path+method จาก Express Router เพื่อกันพลาด route ที่ UI พึ่งพา */
function collectRoutes(router: { stack?: Layer[] }): Array<{ method: string; path: string }> {
  const out: Array<{ method: string; path: string }> = [];
  for (const layer of router.stack ?? []) {
    const route = layer.route;
    if (!route?.path || !route.methods) {
      continue;
    }
    for (const [method, enabled] of Object.entries(route.methods)) {
      if (enabled) {
        out.push({ method: method.toUpperCase(), path: String(route.path) });
      }
    }
  }
  return out;
}

describe("direct appointment routes", () => {
  it("staff creates appointments and students may cancel their own", () => {
    const staff = collectRoutes(mentalHealthRoutes as { stack?: Layer[] });
    const student = collectRoutes(studentRoutes as { stack?: Layer[] });
    assert.ok(staff.some(({ method, path }) => method === "POST" && path === "/appointments"));
    assert.ok(student.some(({ method, path }) => method === "POST" && path === "/mental-health-appointments/:appointmentId/cancel"));
    const advisor = collectRoutes(advisorRoutes as { stack?: Layer[] });
    assert.ok(advisor.some(({ method, path }) => method === "PATCH" && path === "/consultation-requests/:requestId"));
    assert.equal([...staff, ...student, ...advisor].some(({ path }) => path.includes("/schedule-offers")), false);
  });
});
