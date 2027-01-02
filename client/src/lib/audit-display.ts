/**
 * จัดรูปข้อความ Audit Log ให้เป็นทางการและอ่านรู้เรื่อง (ฝั่ง client)
 * — สอดคล้องกับ server/src/lib/audit-display.ts
 */

import {
  formatOfficialRecordCode,
  formatOfficialTargetCode,
  isInternalOpaqueId,
} from "./official-ref";

type AuditDisplayInput = {
  action: string;
  description?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  createdAt?: Date | string | null;
  studentId?: string | null;
  employeeId?: string | null;
};

const ROLE_PREFIX_LABEL: Record<string, string> = {
  admin: "ผู้ดูแลระบบ",
  advisor: "อาจารย์ที่ปรึกษา",
  alerts: "การแจ้งเตือน",
  auth: "การยืนยันตัวตน",
  consultation: "การนัดปรึกษา",
  executive: "ผู้บริหาร",
  instructor: "อาจารย์ผู้สอน",
  "mental-health": "ผู้เชี่ยวชาญ",
  mental_health: "ผู้เชี่ยวชาญ",
  "screening-review": "ทบทวนผลคัดกรอง",
  student: "นักศึกษา",
  "student-development": "งานพัฒนานักศึกษา",
  student_development: "งานพัฒนานักศึกษา",
};

const ACTION_LABEL_MAP: Record<string, string> = {
  "auth.login.success": "เข้าสู่ระบบสำเร็จ",
  "auth.login.failed": "เข้าสู่ระบบไม่สำเร็จ",
  "auth.refresh.reuse-detected": "ตรวจพบการนำ refresh token กลับมาใช้",
  "security.privilege-probe": "พยายามเข้าถึงโซนสิทธิ์สูงโดยไม่ได้รับอนุญาต",
  "security.rate-limit": "ถูกจำกัดอัตราคำขอจากความถี่ผิดปกติ",
  "security.authz-denied": "ปฏิเสธสิทธิ์เข้าถึงทรัพยากรอ่อนไหว",
  "auth.logout": "ออกจากระบบ",
  "auth.password-reset.request": "ขอรีเซ็ตรหัสผ่าน",
  "auth.password-reset.complete": "รีเซ็ตรหัสผ่านสำเร็จ",
  "auth.password-change": "เปลี่ยนรหัสผ่านสำเร็จ",
  "auth.password-change.failed": "เปลี่ยนรหัสผ่านไม่สำเร็จ",
  "admin.student.create": "สร้างบัญชีนักศึกษา",
  "admin.user.create": "สร้างบัญชีบุคลากร",
  "admin.student.update": "แก้ไขบัญชีนักศึกษา",
  "admin.user.update": "แก้ไขบัญชีบุคลากร",
  "admin.student.delete": "ลบบัญชีนักศึกษา",
  "admin.user.delete": "ลบบัญชีบุคลากร",
  "admin.student.import": "นำเข้าข้อมูลนักศึกษา",
  "admin.user.import": "นำเข้าข้อมูลบุคลากร",
  "admin.student.study-year.bulk-update": "เลื่อนชั้นปีแบบกลุ่ม",
  "admin.roster.export": "ดาวน์โหลดรายชื่อสมาชิก",
  "admin.academic-calendar.update": "ตั้งวันเริ่มภาคเรียน",
  "admin.advisor-assignment.assign": "มอบหมายอาจารย์ที่ปรึกษา",
  "admin.user.password-reset": "รีเซ็ตรหัสผ่านผู้ใช้",
  "admin.integration.login": "เปลี่ยนวิธีเข้าสู่ระบบ",
  "admin.integration.sso": "แก้ค่า KKU SSO",
  "admin.integration.email": "แก้ค่าการส่งอีเมล",
  "admin.integration.ai": "แก้ค่าแชท AI",
  "admin.survey.create": "สร้างแบบประเมิน",
  "admin.survey.update": "แก้ไขแบบประเมิน",
  "admin.survey.delete": "ลบแบบประเมิน",
  "admin.survey.version.publish": "เผยแพร่เวอร์ชันแบบประเมิน",
  "admin.survey.duplicate": "ทำสำเนาแบบประเมิน",
  "admin.survey.answers.read": "ดูคำตอบแบบสอบถาม",
  "admin.survey.answers.export": "ดาวน์โหลดคำตอบแบบสอบถาม",
  "executive.survey.answers.read": "ดูคำตอบแบบสอบถาม",
  "executive.survey.answers.export": "ดาวน์โหลดคำตอบแบบสอบถาม",
  "advisor.survey.answers.read": "ดูคำตอบแบบสอบถาม",
  "mental_health.survey.answers.read": "ดูคำตอบแบบสอบถาม",
  "admin.survey.link.create": "เพิ่มเส้นโยงแบบประเมิน",
  "admin.survey.link.update": "แก้เส้นโยงแบบประเมิน",
  "admin.survey.link.delete": "ลบเส้นโยงแบบประเมิน",
  "admin.survey.wave.create": "สร้างรอบเปิดแบบประเมิน",
  "admin.survey.wave.open": "เปิดรอบแบบประเมิน",
  "admin.survey.wave.close": "ปิดรอบแบบประเมิน",
  "admin.survey.wave.cancel": "ยกเลิกรอบแบบประเมิน",
  "advisor.student-history.view": "เปิดดูประวัตินักศึกษา",
  "advisor.assessment-history.view": "เปิดดูประวัติผลประเมิน",
  "advisor.referral.create": "สร้างรายการส่งต่อ",
  "advisor.observation.create": "บันทึกการสังเกตการณ์",
  "advisor.learning-issue.create": "แจ้งปัญหาการเรียน/ฝึก",
  "advisor.learning-issue.plan": "ปรับแผนช่วยเหลือการเรียน",
  "advisor.learning-issue.instructor": "เลือกอาจารย์ผู้สอนที่ประสาน",
  "advisor.learning-issue.resolve": "ปิดเรื่องปัญหาการเรียน/ฝึก",
  "student.learning-step.done": "ทำขั้นตอนในแผนการเรียนแล้ว",
  "advisor.consultation-request.update": "อัปเดตคำขอปรึกษา",
  "executive.student-detail.view": "เปิดดูรายละเอียดนักศึกษา",
  "executive.assessment-history.view": "เปิดดูประวัติผลประเมิน",
  "mental_health.assessment-history.view": "เปิดดูประวัติผลประเมิน",
  "mental-health.assessment-history.view": "เปิดดูประวัติผลประเมิน",
  "mental-health.student-history.view": "เปิดดูประวัตินักศึกษา",
  "mental-health.referral-history.view": "เปิดดูประวัติการส่งต่อ",
  "mental-health.appointment.create": "สร้างนัดหมาย",
  "mental-health.appointment.cancel": "ยกเลิกนัดหมาย",
  "mental-health.appointment.reschedule": "เลื่อนนัดหมาย",
  "mental-health.appointment.clear-scheduled": "ยกเลิกนัดหมายที่รอดำเนินการ",
  "mental-health.appointment.update-status": "อัปเดตสถานะนัดหมาย",
  "case-follow-up.create": "บันทึกการติดตามเคส",
  "care-monitor.read": "เปิดดูประวัติการติดตามเคส",
  "consultation-room.start": "ขอเริ่มแชทกับผู้เชี่ยวชาญ",
  "consultation-room.claim": "รับห้องแชท",
  "consultation-room.message": "ส่งข้อความในห้องแชทผู้เชี่ยวชาญ",
  "consultation-room.reveal": "เปิดเผยตัวตนในห้องแชท",
  "consultation-room.end": "จบแชทกับผู้เชี่ยวชาญ",
  "consultation-room.hospital-referral": "ส่งต่อโรงพยาบาลจากห้องแชท",
  "staff-consultation.create": "เปิดเรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา",
  "staff-consultation.reply": "ตอบเรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา",
  "staff-consultation.read": "เปิดอ่านเรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา",
  "staff-consultation.close": "ปิดเรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา",
  "care-plan.save": "บันทึกแผนการดูแล",
  "care-plan.step": "อัปเดตขั้นตอนในแผนการดูแล",
  "student.care-plan-step.done": "ทำขั้นตอนในแผนดูแลแล้ว",
  "mental-health.referral.update-status": "อัปเดตสถานะการส่งต่อ",
  "mental-health.specialized-care.create": "เพิ่มบันทึกการดูแลเฉพาะทาง",
  "mental-health.emergency.resolve": "ปิดเคสฉุกเฉิน",
  "student-development.referral.update-status": "อัปเดตสถานะการส่งต่อ",
  "student-development.reminder.create": "สร้างการติดตาม/เตือน",
  "student-development.meeting.schedule": "นัดพบนักศึกษา",
  "student-development.meeting.cancel": "ยกเลิกนัดพบนักศึกษา",
  "instructor.behavior-record.create": "เพิ่มบันทึกพฤติกรรม",
  "consultation.schedule-offer.create": "เสนอเวลานัดหมาย",
  "consultation.schedule-offer.accept": "ยืนยันเวลานัดหมาย",
  "case-intake.create": "เปิดเคสให้นักศึกษา",
  "alerts.acknowledge": "รับทราบการแจ้งเตือน",
  "screening-review.acknowledge": "รับทราบผลคัดกรอง",
  "screening-review.view-detail": "เปิดดูรายละเอียดผลคัดกรอง",
  "screening-review.refer": "ส่งต่อจากผลคัดกรอง",
  "student.assessment.submit": "ส่งแบบประเมิน",
  "student.survey.submit": "ส่งแบบสำรวจ",
  "student.sos.create": "แจ้งเหตุฉุกเฉิน",
  "student.consultation-request.create": "สร้างคำขอปรึกษา",
  "student.consultation-request.cancel-request": "ยกเลิกคำขอปรึกษา",
  "student.counseling-request.create": "ขอรับคำปรึกษาจากผู้เชี่ยวชาญ",
  "student.development-request.create": "ขอนัดงานพัฒนานักศึกษา",
  "student.development-request.cancel": "ยกเลิกคำขอถึงงานพัฒนานักศึกษา",
  "student.mental-health-appointment.cancel": "ยกเลิกนัดผู้เชี่ยวชาญ",
  "student.chat.message": "สนทนากับเพื่อน AI",
  "student.chat.blocked": "ข้อความแชทถูกบล็อก",
  "student.contacts.update": "แก้ไขเบอร์ติดต่อ",
  "student.health-consent.grant": "ให้ความยินยอมข้อมูลสุขภาพ",
  "student.health-consent.withdraw": "ถอนความยินยอมข้อมูลสุขภาพ",
  "student.correction.request": "ขอแก้ไขข้อมูลส่วนบุคคล",
  "student.erasure.request": "ขอลบข้อมูลส่วนบุคคล",
  "admin.correction.approve": "ดำเนินการคำขอแก้ไขข้อมูล",
  "admin.correction.reject": "ไม่อนุมัติคำขอแก้ไขข้อมูล",
  "admin.erasure.approve": "อนุมัติและลบข้อมูลนักศึกษา",
  "admin.erasure.reject": "ไม่อนุมัติคำขอลบข้อมูล",
  "admin.privacy-request.view": "เปิดดูคำขอข้อมูลส่วนบุคคล",
  "auth.access-request.create": "ขอเข้าใช้ระบบ",
  "admin.access-request.view": "เปิดดูคำขอเข้าใช้ระบบ",
  "admin.access-request.approve": "อนุมัติคำขอเข้าใช้ระบบ",
  "admin.access-request.reject": "ไม่อนุมัติคำขอเข้าใช้ระบบ",
  "admin.consent-log.view": "เปิดดูประวัติความยินยอม",
  "admin.email-blast.send": "ส่งอีเมลประกาศ",
  "admin.content-page.create": "สร้างหน้าเว็บ",
  "admin.content-page.update": "แก้ไขหน้าเว็บ",
  "admin.content-page.delete": "ลบหน้าเว็บ",
  "account.profile.update": "แก้ไขโปรไฟล์",
  "site-media.create": "เพิ่มสื่อหน้าเว็บ",
  "site-media.update": "แก้ไขสื่อหน้าเว็บ",
  "site-media.reorder": "จัดลำดับสื่อหน้าเว็บ",
  "site-media.delete": "ลบสื่อหน้าเว็บ",
  "site-media.photo.add": "เพิ่มภาพกิจกรรม",
  "site-media.photo.update": "แก้ไขคำบรรยายภาพกิจกรรม",
  "site-media.photo.delete": "ลบภาพกิจกรรม",
  "service-evaluation.create": "สร้างแบบประเมินความพึงพอใจ",
  "service-evaluation.update": "แก้ไขแบบประเมินความพึงพอใจ",
  "service-evaluation.status": "เปลี่ยนสถานะแบบประเมินความพึงพอใจ",
  "service-evaluation.respond": "มีผู้ตอบแบบประเมินความพึงพอใจ",
  "admin.advisor-assignment.import": "นำเข้าการจับคู่อาจารย์ที่ปรึกษา",
  "admin.site-settings.update": "แก้การตั้งค่าระบบ",
  "advisor.appointment.create": "นัดพบนักศึกษา",
  "advisor.care-record.create": "บันทึกการพูดคุย",
  "alerts.close": "ปิดการแจ้งเตือน",
  "backup.unhealthy": "การสำรองข้อมูลไม่สำเร็จ",
  "crisis-contact.create": "บันทึกผลการติดต่อเรื่องเร่งด่วน",
  "executive.assessment-history.export": "ดาวน์โหลดประวัติผลประเมิน",
  "executive.referral-detail.view": "เปิดดูรายละเอียดเคสส่งต่อ",
  "mental-health.referral.hospital": "ส่งต่อโรงพยาบาล",
  "mental-health.referral.hospital-outcome": "บันทึกผลจากโรงพยาบาล",
  "mental-health.referral.take-over": "รับช่วงเคสต่อ",
  "student-care.reminder.send": "ส่งข้อความเตือนนักศึกษา",
  "student-development.referral.claim": "รับเคสส่งต่อ",
  "student-development.referral.detail-read": "เปิดดูรายละเอียดเคสส่งต่อ",
  "student.counseling-request.cancel": "ยกเลิกคำขอปรึกษา",
  "system.account-retention.delete": "ลบบัญชีที่พ้นกำหนดเก็บ",
  "system.erasure.profile-cleanup": "ลบรูปโปรไฟล์ตามคำขอลบข้อมูล",
  "system.health-data-retention.purge": "ลบข้อมูลสุขภาพที่พ้นกำหนดเก็บ",
};

const ACTION_DETAIL_MAP: Record<string, string> = {
  "auth.login.success": "สร้างเซสชันเข้าสู่ระบบใหม่ให้ผู้ใช้งาน",
  "auth.login.failed": "การยืนยันตัวตนไม่ผ่านหรือบัญชีไม่พร้อมใช้งาน",
  "auth.refresh.reuse-detected": "เพิกถอนเซสชันทั้งหมดหลังพบการนำโทเค็นกลับมาใช้ซ้ำ",
  "security.privilege-probe": "บัญชีที่มีสิทธิ์ต่ำพยายามเรียก API ของแอดมินหรือผู้บริหาร",
  "security.rate-limit": "ระบบระงับคำขอชั่วคราวหลังพบการยิงถี่ผิดปกติ",
  "security.authz-denied": "ปฏิเสธการเข้าถึงทรัพยากรที่ต้องใช้สิทธิ์สูงกว่า",
  "auth.logout": "สิ้นสุดเซสชันของผู้ใช้งาน",
  "auth.password-reset.request": "บันทึกคำขอสำหรับตั้งรหัสผ่านใหม่",
  "auth.password-reset.complete": "ยืนยันการตั้งรหัสผ่านใหม่เรียบร้อย",
  "auth.password-change": "อัปเดตรหัสผ่านและออกโทเค็นการใช้งานใหม่",
  "auth.password-change.failed": "ปฏิเสธการเปลี่ยนรหัสผ่านจากข้อมูลเดิมไม่ถูกต้อง",
  "admin.student.create": "เพิ่มบัญชีนักศึกษาใหม่เข้าสู่ระบบ",
  "admin.user.create": "เพิ่มบัญชีบุคลากรใหม่เข้าสู่ระบบ",
  "admin.student.update": "ปรับปรุงข้อมูลนักศึกษาในระบบ",
  "admin.user.update": "ปรับปรุงข้อมูลบุคลากรในระบบ",
  "admin.student.delete": "ลบบัญชีนักศึกษาออกจากระบบ",
  "admin.user.delete": "ลบบัญชีบุคลากรออกจากระบบ",
  "admin.student.import": "นำเข้าข้อมูลนักศึกษาแบบกลุ่มจากไฟล์",
  "admin.user.import": "นำเข้าข้อมูลบุคลากรแบบกลุ่มจากไฟล์",
  "admin.student.study-year.bulk-update": "ปรับชั้นปีนักศึกษาแบบกลุ่มในครั้งเดียว",
  "admin.roster.export": "ดาวน์โหลดรายชื่อสมาชิกตามตัวกรองที่เลือก",
  "admin.advisor-assignment.assign": "บันทึกการจับคู่นักศึกษากับอาจารย์ที่ปรึกษา",
  "admin.integration.login": "เปิดหรือปิดการเข้าด้วยรหัสผ่านและ KKU SSO",
  "admin.integration.sso": "เปลี่ยนค่าเชื่อมต่อ KKU SSO",
  "admin.integration.email": "เปลี่ยนวิธีหรือบัญชีที่ใช้ส่งอีเมล",
  "admin.integration.ai": "เปิดปิดแชท AI หรือเปลี่ยน key และโมเดลของ KKU AI",
  "admin.survey.create": "สร้างแบบประเมินใหม่ในระบบ",
  "admin.survey.update": "ปรับปรุงเนื้อหาหรือการตั้งค่าแบบประเมิน",
  "admin.survey.delete": "ลบแบบประเมินออกจากระบบ",
  "admin.survey.version.publish": "เผยแพร่เวอร์ชันแบบประเมินให้ใช้งาน",
  "admin.survey.duplicate": "สร้างสำเนาแบบประเมินจากต้นฉบับ",
  "admin.survey.answers.read": "เปิดดูคำตอบรายข้อที่บันทึกไว้",
  "admin.survey.answers.export": "ดาวน์โหลดผลและคำตอบที่บันทึกไว้ของแบบสอบถาม",
  "executive.survey.answers.read": "เปิดดูคำตอบที่ได้รับแจ้งสิทธิ์ของผู้บริหาร",
  "executive.survey.answers.export": "ดาวน์โหลดคำตอบแบบสอบถามของนักศึกษารายคน",
  "advisor.survey.answers.read": "เปิดดูคำตอบของนักศึกษาในความดูแล",
  "mental_health.survey.answers.read": "เปิดดูคำตอบของนักศึกษาในเคสที่รับดูแล",
  "admin.survey.link.create": "กำหนดแบบประเมินที่ให้ทำต่อและเงื่อนไข",
  "admin.survey.link.update": "เปลี่ยนเงื่อนไขของแบบประเมินที่ให้ทำต่อ",
  "admin.survey.link.delete": "เลิกส่งแบบประเมินที่ให้ทำต่อ",
  "admin.survey.wave.create": "กำหนดรอบเปิดให้แบบประเมิน",
  "admin.survey.wave.open": "เปิดรับการตอบแบบประเมินตามรอบที่กำหนด",
  "admin.survey.wave.close": "ปิดรับการตอบแบบประเมินของรอบนี้",
  "admin.survey.wave.cancel": "ยกเลิกรอบแบบประเมินก่อนเปิดหรือระหว่างรอบ",
  "advisor.student-history.view": "เข้าถึงหน้าประวัติและข้อมูลย้อนหลังของนักศึกษา",
  "advisor.assessment-history.view": "เข้าถึงประวัติผลประเมินย้อนหลังของนักศึกษา",
  "advisor.referral.create": "สร้างคำขอส่งต่อไปยังหน่วยงานที่เกี่ยวข้อง",
  "advisor.observation.create": "บันทึกข้อสังเกตเพื่อติดตามนักศึกษา",
  "advisor.learning-issue.create": "แจ้งปัญหาการเรียนรายวิชาหรือการฝึกปฏิบัติของนักศึกษา",
  "advisor.learning-issue.plan": "เพิ่ม แก้สถานะ หรือลบขั้นตอนในแผนช่วยเหลือการเรียน",
  "advisor.learning-issue.instructor": "เลือกหรือเปลี่ยนอาจารย์ผู้สอนที่ช่วยเรื่องการเรียนหรือการฝึก",
  "advisor.learning-issue.resolve": "สรุปผลและปิดเรื่องปัญหาการเรียนหรือการฝึก",
  "student.learning-step.done": "นักศึกษาบันทึกว่าทำขั้นตอนของตนในแผนช่วยเหลือการเรียนแล้ว",
  "advisor.consultation-request.update": "ปรับสถานะหรือรายละเอียดคำขอปรึกษา",
  "executive.student-detail.view": "เข้าถึงข้อมูลสรุปรายละเอียดของนักศึกษา",
  "executive.assessment-history.view": "เข้าถึงประวัติผลประเมินย้อนหลังของนักศึกษา",
  "mental_health.assessment-history.view": "เข้าถึงประวัติผลประเมินย้อนหลังของนักศึกษา",
  "mental-health.assessment-history.view": "เข้าถึงประวัติผลประเมินย้อนหลังของนักศึกษา",
  "mental-health.student-history.view": "เข้าถึงหน้าประวัติและข้อมูลย้อนหลังของนักศึกษา",
  "mental-health.referral-history.view": "เข้าถึงประวัติการส่งต่อของนักศึกษา",
  "mental-health.appointment.create": "สร้างนัดหมายติดตามกับนักศึกษา",
  "mental-health.appointment.cancel": "ยกเลิกนัดหมายที่กำหนดไว้",
  "mental-health.appointment.reschedule": "เปลี่ยนวันเวลาหรือสถานที่ของนัดหมาย",
  "mental-health.appointment.clear-scheduled": "ยกเลิกนัดหมายที่ยังไม่ถึงกำหนดหลายรายการ",
  "mental-health.appointment.update-status": "ปรับสถานะการนัดหมาย",
  "case-follow-up.create": "บันทึกผลติดตาม สี และรอบติดตามถัดไปของเคส",
  "care-monitor.read": "เข้าถึงอาการ ประเด็น และผลลัพธ์ของการติดตามเคส",
  "staff-consultation.create": "ส่งเรื่องนักศึกษาถึงอีกฝ่ายโดยตรง ไม่บันทึกข้อความ",
  "staff-consultation.reply": "ตอบในเรื่องที่เปิดอยู่ ไม่บันทึกข้อความ",
  "staff-consultation.read": "เข้าถึงข้อความของเรื่องที่คุยกัน",
  "staff-consultation.close": "จบเรื่องที่คุยกัน ประวัติยังอ่านได้",
  "care-plan.save": "บันทึกแผนการดูแลรายบุคคลของเคส",
  "care-plan.step": "บันทึกความคืบหน้าของแผนการดูแลรายบุคคล",
  "student.care-plan-step.done": "นักศึกษาบันทึกว่าทำขั้นตอนของตนในแผนดูแลแล้ว",
  "mental-health.referral.update-status": "อัปเดตสถานะการติดตามเคสส่งต่อ",
  "mental-health.specialized-care.create": "เพิ่มข้อมูลการดูแลเฉพาะทางในระบบ",
  "mental-health.emergency.resolve": "ปิดเคสฉุกเฉินหลังดำเนินการแล้ว",
  "student-development.referral.update-status": "อัปเดตสถานะการติดตามเคสส่งต่อ",
  "student-development.reminder.create": "สร้างรายการติดตามหรือเตือนสำหรับนักศึกษา",
  "student-development.meeting.schedule": "นัดพบนักศึกษาและแจ้งวันเวลาสถานที่",
  "student-development.meeting.cancel": "ยกเลิกนัดพบนักศึกษาและแจ้งให้ทราบ",
  "instructor.behavior-record.create": "สร้างรายการบันทึกพฤติกรรมใหม่",
  "consultation.schedule-offer.create": "เสนอช่วงเวลานัดหมายให้ฝ่ายที่เกี่ยวข้องยืนยัน",
  "consultation.schedule-offer.accept": "ยืนยันช่วงเวลานัดหมายที่เสนอไว้",
  "alerts.acknowledge": "ผู้ใช้งานรับทราบเหตุแจ้งเตือนแล้ว",
  "screening-review.acknowledge": "รับทราบผลคัดกรองที่อยู่ในคิวทบทวน",
  "screening-review.view-detail": "เปิดดูรายละเอียดผลคัดกรองที่ต้องทบทวน",
  "screening-review.refer": "สร้างการส่งต่อจากผลคัดกรอง",
  "student.assessment.submit": "นักศึกษาส่งแบบประเมินเข้าระบบ",
  "student.survey.submit": "นักศึกษาส่งแบบสำรวจเข้าระบบ",
  "student.sos.create": "สร้างเหตุฉุกเฉินเพื่อขอความช่วยเหลือ",
  "student.consultation-request.create": "นักศึกษาสร้างคำขอปรึกษาใหม่",
  "student.consultation-request.cancel-request": "นักศึกษายกเลิกคำขอปรึกษา",
  "student.counseling-request.create": "นักศึกษาขอรับคำปรึกษาจากผู้เชี่ยวชาญ",
  "student.development-request.create": "นักศึกษาขอนัดงานพัฒนานักศึกษา",
  "student.development-request.cancel": "นักศึกษายกเลิกคำขอถึงงานพัฒนานักศึกษา",
  "student.mental-health-appointment.cancel": "นักศึกษายกเลิกนัดกับผู้เชี่ยวชาญ",
  "student.chat.message": "บันทึกการสนทนากับเพื่อน AI",
  "student.chat.blocked": "ระบบบล็อกข้อความที่ไม่ผ่านเกณฑ์ความปลอดภัย",
};

const ENTITY_LABEL_MAP: Record<string, string> = {
  AuthSession: "เซสชันเข้าสู่ระบบ",
  User: "บัญชีผู้ใช้งาน",
  StudentAccount: "บัญชีนักศึกษา",
  StaffAccount: "บัญชีบุคลากร",
  Alert: "การแจ้งเตือน",
  StudentAssessment: "แบบประเมินนักศึกษา",
  Survey: "แบบประเมิน",
  SurveyWave: "รอบแบบประเมิน",
  SurveyLink: "เส้นโยงแบบประเมิน",
  IntegrationSetting: "การเชื่อมต่อระบบ",
  SurveyResponse: "ผลตอบแบบประเมิน",
  EmergencyCase: "เคสฉุกเฉิน",
  CaseReferral: "รายการส่งต่อ",
  StaffConsultation: "เรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา",
  OpenConsultationRoom: "ห้องแชทผู้เชี่ยวชาญ",
  BehaviorRecord: "บันทึกพฤติกรรม",
  SpecializedCareRecord: "บันทึกการดูแลเฉพาะทาง",
  StudentAdvisorAssignment: "การมอบหมายอาจารย์ที่ปรึกษา",
  ConsultationRequest: "คำขอปรึกษา",
  ConsultationScheduleOffer: "ข้อเสนอนัดหมาย",
  Appointment: "นัดหมาย",
  StudentChat: "การสนทนาเพื่อน AI",
  Reminder: "การติดตาม/เตือน",
  AcademicTermCalendar: "วันเริ่มภาคเรียน",
  LearningIssue: "ปัญหาการเรียน/ฝึก",
  ErasureRequest: "คำขอลบข้อมูล",
  DataCorrectionRequest: "คำขอแก้ไขข้อมูล",
  HealthDataConsent: "ความยินยอมข้อมูลสุขภาพ",
  ConsentRecord: "ความยินยอมคุกกี้",
  EmailBlast: "อีเมลประกาศ",
  SiteMediaItem: "สื่อหน้าเว็บ",
  ServiceEvaluation: "แบบประเมินความพึงพอใจ",
  AccessRequest: "คำขอเข้าใช้ระบบ",
  Backup: "การสำรองข้อมูล",
  CareRecord: "บันทึกการดูแล",
  ContentPage: "หน้าเว็บไซต์",
  CrisisContact: "การติดต่อเรื่องเร่งด่วน",
  HealthDataRetention: "การเก็บข้อมูลสุขภาพ",
  MentalHealthAppointment: "นัดหมายผู้เชี่ยวชาญ",
  Security: "ความปลอดภัย",
  SiteSettings: "การตั้งค่าระบบ",
  StudentMeeting: "นัดพบนักศึกษา",
  SurveyVersion: "เวอร์ชันแบบประเมิน",
};

const OP_LABEL_MAP: Record<string, string> = {
  create: "สร้างรายการใหม่",
  update: "ปรับปรุงข้อมูล",
  delete: "ลบรายการ",
  open: "เปิดใช้งาน",
  close: "ปิดใช้งาน",
  cancel: "ยกเลิก",
  duplicate: "ทำสำเนา",
  submit: "ส่งข้อมูล",
  confirm: "ยืนยัน",
  view_assessment_history: "เปิดดูประวัติผลประเมิน",
  view_advisee_history: "เปิดดูประวัตินักศึกษาในที่ปรึกษา",
  view_student_history: "เปิดดูประวัตินักศึกษา",
  view_referral_history: "เปิดดูประวัติการส่งต่อ",
  view_sensitive_detail: "เปิดดูรายละเอียดข้อมูลอ่อนไหว",
  create_referral: "สร้างรายการส่งต่อ",
  observation_report: "บันทึกการสังเกตการณ์",
  behavior_record: "บันทึกพฤติกรรม",
  care_note: "บันทึกการดูแล",
  create_appointment: "สร้างนัดหมาย",
  cancel_appointment: "ยกเลิกนัดหมาย",
  cancel_upcoming: "ยกเลิกนัดหมายที่รอดำเนินการ",
  ANONYMOUS: "ไม่ระบุตัวตน",
  IDENTIFIED: "ระบุตัวตน",
  STUDENT: "นักศึกษา",
  SPECIALIST: "ผู้เชี่ยวชาญ",
  PENDING: "รอดำเนินการ",
  APPROVED: "อนุมัติแล้ว",
  REJECTED: "ไม่อนุมัติ",
  ACCEPTED: "รับเรื่องแล้ว",
  IN_PROGRESS: "กำลังดำเนินการ",
  SCHEDULED: "นัดแล้ว",
  COMPLETED: "เสร็จแล้ว",
  CLOSED: "ปิดแล้ว",
  CANCELLED: "ยกเลิกแล้ว",
  DELETED: "ลบแล้ว",
  OPEN: "เปิดอยู่",
  DRAFT: "ฉบับร่าง",
  ADVISOR: "อาจารย์ที่ปรึกษา",
  INSTRUCTOR: "อาจารย์ผู้สอน",
  STUDENT_DEVELOPMENT: "งานพัฒนานักศึกษา",
  MENTAL_HEALTH: "ผู้เชี่ยวชาญ",
  COUNSELING_CENTER: "ศูนย์ให้คำปรึกษา",
  EXECUTIVE: "ผู้บริหาร",
  ADMIN: "ผู้ดูแลระบบ",
  true: "ใช่",
  false: "ไม่ใช่",
  success: "สำเร็จ",
  failed: "ไม่สำเร็จ",
  blocked: "ถูกระงับ",
  replied: "ตอบแล้ว",
  returned: "ส่งคืนแล้ว",
  done: "เสร็จแล้ว",
  cleared: "ล้างแล้ว",
  hidden: "ซ่อนแล้ว",
  inactive: "บัญชีปิดใช้งาน",
  not_found: "ไม่พบบัญชี",
  bad_password: "รหัสผ่านไม่ถูกต้อง",
  revoked_all: "ออกจากระบบทุกเครื่อง",
  safety_guidance: "ให้ช่องทางช่วยเหลือ",
  set: "ตั้งค่า",
  sso: "KKU SSO",
  logout: "ออกจากระบบ",
  view: "เปิดดู",
  export: "ดาวน์โหลด",
  reopen: "เปิดอีกครั้ง",
  takeover: "รับช่วงต่อ",
  follow_up: "ติดตามผล",
  assign_advisor: "กำหนดอาจารย์ที่ปรึกษา",
  advisor_assignment_import: "นำเข้าการจับคู่อาจารย์ที่ปรึกษา",
  acknowledge_screening_review: "รับทราบผลคัดกรอง",
  view_screening_review_detail: "เปิดดูรายละเอียดผลคัดกรอง",
  record_screening_follow_up: "บันทึกการติดตามผลคัดกรอง",
  refer_from_screening: "ส่งต่อจากผลคัดกรอง",
  counseling_request: "ขอคำปรึกษา",
  create_care_record: "บันทึกการดูแล",
  dismiss_signal: "ปิดสัญญาณ",
  force_delete: "ลบพร้อมคำตอบ",
  promote_all_years: "เลื่อนชั้นปี",
  publish_version: "เผยแพร่เวอร์ชัน",
  read_follow_ups: "เปิดดูการติดตาม",
  read_sensitive_detail: "เปิดดูรายละเอียดข้อมูลอ่อนไหว",
  reschedule_appointment: "เลื่อนนัดหมาย",
};

const META_KEY_LABEL_MAP: Record<string, string> = {
  op: "การดำเนินการ",
  mode: "รูปแบบ",
  side: "ฝ่าย",
  urgent: "เรื่องด่วน",
  status: "สถานะ",
  outcome: "ผลลัพธ์",
  studentId: "รหัสนักศึกษา",
  surveyId: "แบบประเมิน",
  sourceSurveyId: "แบบประเมินต้นทาง",
  waveId: "รอบแบบประเมิน",
  responseId: "ผลตอบแบบประเมิน",
  questionId: "คำถาม",
  versionId: "เวอร์ชันแบบประเมิน",
  referralId: "รายการส่งต่อ",
  caseId: "เคสฉุกเฉิน",
  requestId: "คำขอปรึกษา",
  studentUserId: "บัญชีนักศึกษา",
  userId: "บัญชีผู้ใช้งาน",
  alertId: "การแจ้งเตือน",
  notifiedCount: "จำนวนที่แจ้งเตือน",
  count: "จำนวน",
  directory: "ทะเบียน",
  reason: "เหตุผล",
  persona: "บุคลิกแชท",
  note: "หมายเหตุ",
  issues: "ปัญหา",
  total: "ทั้งหมด",
  created: "เพิ่มใหม่",
  updated: "อัปเดต",
  skipped: "ข้าม",
  failed: "ไม่สำเร็จ",
  wasOpen: "เคยเปิดอยู่",
  audience: "กลุ่มผู้รับ",
  recipients: "จำนวนผู้รับ",
  slot: "ช่องสื่อ",
  isActive: "เผยแพร่",
  photo: "ภาพที่",
  phone: "เบอร์โทร",
  officeRoom: "ห้องพักอาจารย์",
  image: "รูปโปรไฟล์",
  alerts: "การแจ้งเตือน",
  batch: "ชุดที่",
  cancelledAppointments: "นัดที่ยกเลิก",
  careLevel: "ระดับการติดตาม",
  category: "หมวด",
  changed: "ที่เปลี่ยน",
  channel: "ช่องทาง",
  consultations: "คำขอปรึกษา",
  cutoff: "ก่อนวันที่",
  declineOnly: "เฉพาะที่ไม่ยินยอม",
  declinedCount: "ไม่ยินยอม",
  emailFailed: "อีเมลส่งไม่สำเร็จ",
  emailSentCount: "ส่งอีเมลแล้ว",
  emailUnsentCount: "อีเมลที่ไม่ได้ส่ง",
  employeeId: "รหัสบุคลากร",
  followUpDays: "ติดตามในอีก (วัน)",
  graduatedCount: "สำเร็จการศึกษา",
  guardianPhone: "เบอร์ผู้ปกครอง",
  hasNote: "มีหมายเหตุ",
  inApp: "แจ้งในระบบ",
  inAppSentCount: "แจ้งในระบบแล้ว",
  instrument: "แบบประเมิน",
  issueKinds: "ประเภทปัญหา",
  method: "วิธี",
  page: "หน้า",
  path: "เส้นทาง",
  previousAcceptedByUserId: "ผู้รับเรื่องเดิม",
  previousOwner: "ผู้ดูแลเดิม",
  promotedCount: "เลื่อนชั้นแล้ว",
  published: "เผยแพร่",
  reasonCode: "เหตุผล",
  recipientCount: "จำนวนผู้รับ",
  referralIds: "รายการส่งต่อ",
  responseCount: "จำนวนคำตอบ",
  returnedToQueue: "คืนเข้าคิว",
  role: "บทบาท",
  route: "เส้นทาง",
  scope: "ขอบเขต",
  sourceId: "ต้นทาง",
  sourceType: "ประเภทต้นทาง",
  studentCount: "จำนวนนักศึกษา",
  target: "ปลายทาง",
  teacherId: "อาจารย์",
  type: "ประเภท",
  unchanged: "ไม่เปลี่ยน",
  unexpectedError: "ข้อผิดพลาด",
  version: "เวอร์ชัน",
};

/** สร้างเลขอ้างอิงบันทึกระบบแบบทางการ (ไม่โชว์ CUID) */
export function formatAuditLogRef(
  id: string | null | undefined,
  createdAt?: Date | string | null
): string {
  return formatOfficialRecordCode({
    id,
    kind: "AUD",
    createdAt,
  });
}

/** สร้างรหัสเป้าหมายแบบทางการ หรือใช้รหัสนักศึกษา/บุคลากรถ้ามี */
export function formatAuditTargetRef(input: {
  entityId?: string | null;
  entityType?: string | null;
  createdAt?: Date | string | null;
  studentId?: string | null;
  employeeId?: string | null;
}): string {
  return formatOfficialTargetCode(input);
}

/** แปลง IP ให้สื่อความหมาย โดยเฉพาะ localhost ของเครื่องพัฒนา */
export function formatAuditIpAddress(ip: string | null | undefined): string {
  if (!ip) {
    return "-";
  }

  const normalized = ip.trim().toLowerCase();
  if (
    normalized === "::1" ||
    normalized === "127.0.0.1" ||
    normalized === "::ffff:127.0.0.1"
  ) {
    return "localhost";
  }

  if (normalized.startsWith("::ffff:")) {
    return ip.trim().slice("::ffff:".length);
  }

  return ip.trim();
}

/** ปรับชื่อ action ของบัญชีนักศึกษาที่บันทึกด้วย prefix admin.user.* */
export function normalizeAuditAction(action: string, description?: string | null): string {
  if (!action.startsWith("admin.user.")) {
    return action;
  }

  if ((description || "").toUpperCase().includes("STUDENT ACCOUNT")) {
    return action.replace("admin.user.", "admin.student.");
  }

  return action;
}

const humanizeActionByPattern = (action: string): string | null => {
  if (/\.assessment-history\.view$/i.test(action)) {
    return "เปิดดูประวัติผลประเมิน";
  }

  if (/\.student-history\.view$/i.test(action)) {
    return "เปิดดูประวัตินักศึกษา";
  }

  if (/\.student-detail\.view$/i.test(action)) {
    return "เปิดดูรายละเอียดนักศึกษา";
  }

  if (/\.referral-history\.view$/i.test(action)) {
    return "เปิดดูประวัติการส่งต่อ";
  }

  return null;
};

/** คืนชื่อกิจกรรมภาษาไทย ถ้าไม่รู้จักจะพยายามเดาจากรูปแบบ action */
export function resolveAuditActionLabel(action: string, description?: string | null): string {
  const normalized = normalizeAuditAction(action, description);
  if (ACTION_LABEL_MAP[normalized]) {
    return ACTION_LABEL_MAP[normalized];
  }

  const patterned = humanizeActionByPattern(normalized);
  if (patterned) {
    return patterned;
  }

  const [prefix] = normalized.split(".");
  const roleLabel = ROLE_PREFIX_LABEL[prefix];
  if (roleLabel) {
    return `กิจกรรมของ${roleLabel}`;
  }

  return "กิจกรรมในระบบ";
}

const METADATA_REFERENCE_TYPES: Record<string, string> = {
  surveyId: "Survey",
  sourceSurveyId: "Survey",
  waveId: "SurveyWave",
  responseId: "SurveyResponse",
  questionId: "SurveyQuestion",
  versionId: "SurveyVersion",
  referralId: "CaseReferral",
  caseId: "EmergencyCase",
  requestId: "ConsultationRequest",
  studentId: "StudentAccount",
  studentUserId: "StudentAccount",
  userId: "User",
  alertId: "Alert",
};

const formatMetadataValue = (key: string, value: string): string =>
  isInternalOpaqueId(value)
    ? formatOfficialRecordCode({ id: value, entityType: METADATA_REFERENCE_TYPES[key] })
    : value;

/** รหัสภายในที่ใช้ไล่ log บนเซิร์ฟเวอร์ ไม่มีความหมายกับผู้อ่านหน้านี้ */
const HIDDEN_METADATA_KEYS = new Set(["reqId", "identifierKind"]);

const parseMetadataPairs = (description: string): Array<{ key: string; value: string }> => {
  const pairs: Array<{ key: string; value: string }> = [];
  for (const part of description.split(/\s+/)) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }
    const key = part.slice(0, separatorIndex).trim();
    const value = part.slice(separatorIndex + 1).trim();
    if (!key || !value || HIDDEN_METADATA_KEYS.has(key)) {
      continue;
    }
    pairs.push({ key, value });
  }
  return pairs;
};

/** แปลง description แบบ key=value ให้เป็นประโยคภาษาไทยสั้นๆ */
export function humanizeAuditMetadata(description: string | null | undefined): string | null {
  if (!description) {
    return null;
  }

  const text = description.replace(/\s*\[req:[^\]]*\]/g, "").trim();
  if (!text || text === "ok") {
    return null;
  }

  if (!text.includes("=")) {
    return text;
  }

  const pairs = parseMetadataPairs(text);
  if (pairs.length === 0) {
    return /^reqId=\S+$/.test(text) ? null : text;
  }

  const opPair = pairs.find((pair) => pair.key === "op");
  if (opPair && OP_LABEL_MAP[opPair.value]) {
    const extras = pairs
      .filter((pair) => pair.key !== "op")
      .map((pair) => {
        const keyLabel = META_KEY_LABEL_MAP[pair.key] ?? pair.key;
        return `${keyLabel} ${OP_LABEL_MAP[pair.value] ?? formatMetadataValue(pair.key, pair.value)}`;
      });

    if (extras.length === 0) {
      return OP_LABEL_MAP[opPair.value];
    }

    return `${OP_LABEL_MAP[opPair.value]} (${extras.join(", ")})`;
  }

  return pairs
    .map((pair) => {
      const keyLabel = META_KEY_LABEL_MAP[pair.key] ?? pair.key;
      const valueLabel = OP_LABEL_MAP[pair.value] ?? formatMetadataValue(pair.key, pair.value);
      return `${keyLabel}: ${valueLabel}`;
    })
    .join(" · ");
}

/** คืนรายละเอียดกิจกรรมภาษาไทย โดยไม่โชว์ metadata ดิบถ้าแปลงได้ */
export function resolveAuditActionDetail(action: string, description?: string | null): string {
  const normalized = normalizeAuditAction(action, description);
  if (ACTION_DETAIL_MAP[normalized]) {
    return ACTION_DETAIL_MAP[normalized];
  }

  if (/\.assessment-history\.view$/i.test(normalized)) {
    return "เข้าถึงประวัติผลประเมินย้อนหลังของนักศึกษา";
  }

  if (/\.student-history\.view$/i.test(normalized)) {
    return "เข้าถึงหน้าประวัติและข้อมูลย้อนหลังของนักศึกษา";
  }

  const humanized = humanizeAuditMetadata(description);
  if (humanized) {
    return humanized;
  }

  return "บันทึกกิจกรรมภายในระบบ";
}

/** แปลงชนิด entity เป็นป้ายภาษาไทย */
export function resolveAuditEntityLabel(entityType: string | null | undefined): string {
  if (!entityType) {
    return "ระบบ";
  }

  return ENTITY_LABEL_MAP[entityType] ?? entityType;
}

/** เลือกป้ายเป้าหมายให้อ่านรู้เรื่องตามประเภทกิจกรรม */
export function resolveAuditTargetLabel(
  action: string,
  entityType?: string | null,
  description?: string | null
): string {
  const normalized = normalizeAuditAction(action, description);

  if (normalized.startsWith("admin.student.")) {
    return "บัญชีนักศึกษา";
  }

  if (normalized.startsWith("admin.user.")) {
    return "บัญชีบุคลากร";
  }

  if (
    /\.(student-history|assessment-history|student-detail|referral-history)\.view$/i.test(normalized) ||
    normalized.startsWith("student.") ||
    normalized.includes("referral") ||
    normalized.includes("appointment") ||
    normalized.includes("observation") ||
    normalized.includes("behavior-record") ||
    normalized.includes("specialized-care") ||
    normalized.includes("screening-review")
  ) {
    if (!entityType || entityType === "User") {
      return "บัญชีนักศึกษา";
    }
  }

  if (normalized.startsWith("auth.")) {
    return "เซสชันเข้าสู่ระบบ";
  }

  return resolveAuditEntityLabel(entityType);
}

/** รวมข้อความเป้าหมาย + เลขอ้างอิงทางการ สำหรับแสดงในตาราง */
export function formatAuditTargetDisplay(input: AuditDisplayInput): {
  label: string;
  reference: string;
} {
  return {
    label: resolveAuditTargetLabel(input.action, input.entityType, input.description),
    reference: formatAuditTargetRef({
      entityId: input.entityId,
      entityType: input.entityType,
      studentId: input.studentId,
      employeeId: input.employeeId,
    }),
  };
}
