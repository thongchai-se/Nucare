import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import tailwindConfig from "../../tailwind.config";

test("font-sans uses the bundled Thai and Latin fonts before any device font", async () => {
  const { root } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: "font-sans" }] })])
    .process("@tailwind utilities", { from: undefined });
  const families: string[] = [];
  root.walkDecls("font-family", ({ value }) => { families.push(value); });
  assert.deepEqual(families, ['var(--font-sans-thai), var(--font-sans-latin), "Noto Sans Thai", sans-serif']);
});

test("every root body declares the font variables that font-sans reads", () => {
  // global-error มี <html> ของตัวเอง ถ้าไม่ประกาศตัวแปรที่นี่ ข้อความจะกลายเป็นฟอนต์มีเชิงของเบราว์เซอร์
  for (const file of ["layout.tsx", "global-error.tsx"]) {
    const source = readFileSync(join(__dirname, "../app", file), "utf8");
    assert.match(source, /<body className=\{`\$\{fontVariables\} [^`]*\bfont-sans\b/, file);
  }
});
