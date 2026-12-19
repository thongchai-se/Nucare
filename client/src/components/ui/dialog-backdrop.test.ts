import assert from "node:assert/strict";
import test from "node:test";
import type { PointerEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DialogBackdrop } from "./dialog-backdrop";

test("พื้นหลังป๊อปอัปไม่เป็นปุ่มและไม่รับโฟกัส", () => {
  const backdrop = DialogBackdrop({ className: "absolute inset-0" });
  assert.equal(renderToStaticMarkup(backdrop), '<div aria-hidden="true" class="absolute inset-0"></div>');
  assert.ok(!("onClick" in backdrop.props));
  assert.ok(!("onKeyDown" in backdrop.props));
});

test("การกดพื้นหลังสกัดการย้ายโฟกัสโดยไม่มีคำสั่งปิดป๊อปอัป", () => {
  const backdrop = DialogBackdrop({});
  let prevented = false;
  backdrop.props.onPointerDown({ preventDefault: () => { prevented = true; } } as PointerEvent<HTMLDivElement>);
  assert.equal(prevented, true);
});
