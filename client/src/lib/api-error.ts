const FRIENDLY_SYSTEM_ERROR = "ระบบขัดข้อง ลองใหม่อีกครั้ง";
const FRIENDLY_PAYLOAD_TOO_LARGE = "ข้อมูลมีขนาดใหญ่เกินไป ลองลดขนาดแล้วส่งใหม่";

/** คีย์เป็นตัวพิมพ์เล็กทั้งหมด */
const ENGLISH_API_MESSAGE_TH: Record<string, string> = {
  unauthorized: "กรุณาเข้าสู่ระบบใหม่",
  forbidden: "ไม่มีสิทธิ์ดำเนินการนี้",
  "not found": "ไม่พบข้อมูลที่ต้องการ",
  "user not found": "ไม่พบบัญชีนี้",
  "student not found": "ไม่พบข้อมูลนักศึกษา",
  "student id or email already exists": "รหัสนักศึกษาหรืออีเมลนี้ถูกใช้แล้ว",
  "student id, employee id or email already exists": "รหัสหรืออีเมลนี้ถูกใช้แล้ว",
  "employee id is required for non-student roles": "กรุณากรอกรหัสพนักงาน",
  "source and target study year must be different": "กรุณาเลือกชั้นปีใหม่ให้ต่างจากชั้นปีเดิม",
  "user created successfully": "เพิ่มบัญชีแล้ว",
  "user updated successfully": "บันทึกข้อมูลผู้ใช้แล้ว",
  "user deleted successfully": "ลบบัญชีแล้ว",
  "student created successfully": "เพิ่มนักศึกษาแล้ว",
  "student updated successfully": "บันทึกข้อมูลนักศึกษาแล้ว",
  "student deleted successfully": "ลบข้อมูลนักศึกษาแล้ว",
  "advisor assignment updated successfully": "บันทึกอาจารย์ที่ปรึกษาแล้ว",
  "survey created successfully": "สร้างแบบสอบถามแล้ว",
  "survey updated successfully": "บันทึกแบบสอบถามแล้ว",
  "survey deleted successfully": "ลบแบบสอบถามแล้ว",
  "survey version published successfully": "เผยแพร่ชุดคำถามแล้ว",
  "survey duplicated successfully": "ทำสำเนาแบบสอบถามแล้ว",
  "survey response submitted successfully": "ส่งแบบสอบถามแล้ว",
  "wave opened successfully": "เปิดรับคำตอบแล้ว",
  "wave closed successfully": "ปิดรับคำตอบแล้ว",
  "wave cancelled successfully": "ยกเลิกรอบแบบสอบถามแล้ว",
  "invalid payload": "ข้อมูลที่ส่งไม่ถูกต้อง",
  "invalid query": "คำค้นไม่ถูกต้อง",
  "invalid credentials": "อีเมลหรือรหัสผ่านไม่ถูกต้อง",
  "internal server error": FRIENDLY_SYSTEM_ERROR,
  "something went wrong": FRIENDLY_SYSTEM_ERROR,
  "network error": "เชื่อมต่อไม่ได้ ลองเช็กอินเทอร์เน็ตแล้วลองใหม่",
  "request entity too large": FRIENDLY_PAYLOAD_TOO_LARGE,
  "payload too large": FRIENDLY_PAYLOAD_TOO_LARGE,
  "entity too large": FRIENDLY_PAYLOAD_TOO_LARGE,
  "failed to fetch student dashboard": "โหลดหน้าหลักนักศึกษาไม่สำเร็จ",
  "failed to list consultation requests": "โหลดคำขอปรึกษาไม่สำเร็จ",
  "failed to create consultation request": "ส่งคำขอปรึกษาไม่สำเร็จ",
  "failed to cancel consultation request": "ยกเลิกคำขอไม่สำเร็จ",
  "failed to list alerts": "โหลดการแจ้งเตือนไม่สำเร็จ",
  "failed to fetch student development dashboard": "โหลดหน้าพัฒนานักศึกษาไม่สำเร็จ",
};

/** ถ้าข้อความ API เป็นอังกฤษเทคนิค ให้แปลเป็นไทยก่อนโชว์ผู้ใช้ */
export function localizeApiMessage(message: string, fallback = FRIENDLY_SYSTEM_ERROR): string {
  const trimmed = message.trim();
  if (!trimmed) {
    return fallback;
  }
  const key = trimmed.toLowerCase().replace(/[.!]+$/, "");
  if (Object.hasOwn(ENGLISH_API_MESSAGE_TH, key)) {
    return ENGLISH_API_MESSAGE_TH[key];
  }
  if (/entity too large|payload too large/i.test(trimmed)) {
    return FRIENDLY_PAYLOAD_TOO_LARGE;
  }
  if (/^(?:Internal\b|Prisma\b|ECONN|ETIMEDOUT)/i.test(trimmed)) {
    return FRIENDLY_SYSTEM_ERROR;
  }
  // ข้อความอังกฤษล้วนจากเซิร์ฟเวอร์ — ไม่โชว์ศัพท์เทคนิคให้ผู้ใช้
  if (/^(?:Failed to|Invalid|Error)\b/i.test(trimmed) || (!/[\u0E00-\u0E7F]/.test(trimmed) && /[A-Za-z]/.test(trimmed))) {
    return fallback;
  }
  return trimmed;
}

type AxiosLikeError = {
  response?: {
    status?: number;
    data?: { message?: string };
  };
  message?: string;
};

/** ดึงข้อความ error จาก API response ให้เป็นภาษาคนอ่าน — ไม่โชว์ Axios raw message */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const axiosError = error as AxiosLikeError;
    const status = axiosError.response?.status;
    const message =
      typeof axiosError.response?.data?.message === "string"
        ? axiosError.response.data.message.trim()
        : "";

    if (status === 413) {
      return FRIENDLY_PAYLOAD_TOO_LARGE;
    }
    if (message) {
      return localizeApiMessage(message, fallback);
    }
  }

  if (error instanceof Error) {
    const raw = error.message.trim();
    if (/^Request failed with status code 413$/i.test(raw)) {
      return FRIENDLY_PAYLOAD_TOO_LARGE;
    }
    if (/^Request failed with status code \d+$/i.test(raw)) {
      return fallback;
    }
    if (raw) {
      return localizeApiMessage(raw, fallback);
    }
  }

  return fallback;
}
