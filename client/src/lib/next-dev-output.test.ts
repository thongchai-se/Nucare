import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants.js";

const requireConfig = createRequire(import.meta.url);
const { default: loadNextConfig } = requireConfig("../../next.config.mjs") as {
  default: (phase: string) => { distDir: string; env?: Record<string, string> };
};

test("concurrent Next dev servers use separate output paths and builds use .next", (context) => {
  const previousPort = process.env.PORT;
  context.after(() => {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  });

  process.env.PORT = "3000";
  assert.equal(loadNextConfig(PHASE_DEVELOPMENT_SERVER).distDir, ".next-dev-3000");
  process.env.PORT = "3167";
  assert.equal(loadNextConfig(PHASE_DEVELOPMENT_SERVER).distDir, ".next-dev-3167");
  assert.equal(loadNextConfig(PHASE_PRODUCTION_BUILD).distDir, ".next");
  process.env.PORT = "../elsewhere";
  assert.equal(loadNextConfig(PHASE_DEVELOPMENT_SERVER).distDir, ".next-dev-3000");
});

test("development browser calls stay on the configured proxy origin", (context) => {
  const previousProxy = process.env.NUCARE_API_PROXY_URL;
  context.after(() => {
    if (previousProxy === undefined) delete process.env.NUCARE_API_PROXY_URL;
    else process.env.NUCARE_API_PROXY_URL = previousProxy;
  });

  delete process.env.NUCARE_API_PROXY_URL;
  assert.equal(loadNextConfig(PHASE_DEVELOPMENT_SERVER).env, undefined);
  process.env.NUCARE_API_PROXY_URL = "http://localhost:5000";
  assert.equal(loadNextConfig(PHASE_DEVELOPMENT_SERVER).env?.NEXT_PUBLIC_API_URL, "");
  assert.equal(loadNextConfig(PHASE_PRODUCTION_BUILD).env, undefined);
});
