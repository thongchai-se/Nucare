import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Role, SiteMediaSlot } from "@prisma/client";
import { canManageSiteMediaSlot, getManageableSiteMediaSlots } from "./site-media-access";

describe("site-media access", () => {
  it("SMA-01 ฝ่ายพัฒนานักศึกษาจัดการได้ทุกช่อง", () => {
    const slots = [
      SiteMediaSlot.HOME_HERO,
      SiteMediaSlot.HOME_GALLERY,
      SiteMediaSlot.HOME_VIDEO,
      SiteMediaSlot.STUDENT_ACTIVITY,
    ];
    assert.deepEqual(getManageableSiteMediaSlots(Role.STUDENT_DEVELOPMENT), slots);
    for (const slot of slots) {
      assert.equal(canManageSiteMediaSlot(Role.STUDENT_DEVELOPMENT, slot), true);
    }
  });

  it("SMA-02 บัญชีที่มีหลายบทบาทต้องได้รับบทบาทฝ่ายพัฒนานักศึกษาด้วย", () => {
    assert.deepEqual(getManageableSiteMediaSlots(Role.ADMIN), []);
    assert.equal(canManageSiteMediaSlot([Role.ADMIN, Role.STUDENT_DEVELOPMENT], SiteMediaSlot.HOME_GALLERY), true);
  });

  it("SMA-03 บทบาทอื่นจัดการไม่ได้", () => {
    assert.deepEqual(getManageableSiteMediaSlots(undefined), []);
    assert.deepEqual(getManageableSiteMediaSlots(Role.ADVISOR), []);
    assert.deepEqual(getManageableSiteMediaSlots(Role.STUDENT), []);
    assert.equal(canManageSiteMediaSlot(Role.MENTAL_HEALTH, SiteMediaSlot.STUDENT_ACTIVITY), false);
  });
});
