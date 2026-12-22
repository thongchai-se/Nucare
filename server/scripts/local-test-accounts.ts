import { Role } from "@prisma/client";

export type SeedAccount = {
  name: string;
  email: string;
  studentId?: string;
  employeeId?: string;
  studyYear?: number;
  section?: string;
  role: Role;
  additionalRoles: Role[];
  /** true = ใช้รหัส admin จาก env และอัปเดตรหัสทุกครั้งที่ seed */
  isRealAdmin?: boolean;
};

export const localTestAccounts: SeedAccount[] = [
  // --- นิสิต: หลายชั้นปี/กลุ่ม เพื่อเทสแบบประเมิน / คำขอปรึกษา / SOS / แชท ---
  {
    name: "นักศึกษา ตัวอย่าง1",
    email: "student1.example@nucare.local",
    studentId: "681100001-1",
    studyYear: 1,
    section: "A",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง2",
    email: "student2.example@nucare.local",
    studentId: "681100002-2",
    studyYear: 1,
    section: "B",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง3",
    email: "student3.example@nucare.local",
    studentId: "681100003-3",
    studyYear: 2,
    section: "A",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง4",
    email: "student4.example@nucare.local",
    studentId: "681100004-4",
    studyYear: 2,
    section: "B",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง5",
    email: "student5.example@nucare.local",
    studentId: "681100005-5",
    studyYear: 3,
    section: "A",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง6",
    email: "student6.example@nucare.local",
    studentId: "681100006-6",
    studyYear: 3,
    section: "B",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง7",
    email: "student7.example@nucare.local",
    studentId: "681100007-7",
    studyYear: 4,
    section: "A",
    role: Role.STUDENT,
    additionalRoles: [],
  },
  {
    name: "นักศึกษา ตัวอย่าง8",
    email: "student8.example@nucare.local",
    studentId: "681100008-8",
    studyYear: 4,
    section: "B",
    role: Role.STUDENT,
    additionalRoles: [],
  },

  // --- ที่ปรึกษา 2 คน: เทสมอบหมาย / ปรึกษา / ส่งต่อ / เจรจานัด ---
  {
    name: "อาจารย์ที่ปรึกษา ตัวอย่าง1",
    email: "advisor1.example@nucare.local",
    employeeId: "ADV-EX-001",
    role: Role.ADVISOR,
    additionalRoles: [],
  },
  {
    name: "อาจารย์ที่ปรึกษา ตัวอย่าง2",
    email: "advisor2.example@nucare.local",
    employeeId: "ADV-EX-002",
    role: Role.ADVISOR,
    additionalRoles: [],
  },

  // --- งานพัฒนานิสิต ---
  {
    name: "งานพัฒนานักศึกษา ตัวอย่าง1",
    email: "sd1.example@nucare.local",
    employeeId: "SD-EX-001",
    role: Role.STUDENT_DEVELOPMENT,
    additionalRoles: [],
  },
  {
    name: "งานพัฒนานักศึกษา ตัวอย่าง2",
    email: "sd2.example@nucare.local",
    employeeId: "SD-EX-002",
    role: Role.STUDENT_DEVELOPMENT,
    additionalRoles: [],
  },

  // --- ทีมสุขภาพจิต 2 คน: เทสคิว / รับเคส / นัด ---
  {
    name: "ทีมสุขภาพจิต ตัวอย่าง1",
    email: "mh1.example@nucare.local",
    employeeId: "MH-EX-001",
    role: Role.MENTAL_HEALTH,
    additionalRoles: [],
  },
  {
    name: "ทีมสุขภาพจิต ตัวอย่าง2",
    email: "mh2.example@nucare.local",
    employeeId: "MH-EX-002",
    role: Role.MENTAL_HEALTH,
    additionalRoles: [],
  },

  // --- ผู้บริหาร ---
  {
    name: "ผู้บริหาร ตัวอย่าง1",
    email: "executive1.example@nucare.local",
    employeeId: "EXE-EX-001",
    role: Role.EXECUTIVE,
    additionalRoles: [],
  },

  // --- หลายบทบาท (ไม่มี ADMIN) เพื่อเทสสลับ role ---
  {
    name: "บุคลากรหลายบทบาท ตัวอย่าง1",
    email: "multi.sd-advisor.example@nucare.local",
    employeeId: "MULTI-EX-SA-001",
    role: Role.STUDENT_DEVELOPMENT,
    additionalRoles: [Role.ADVISOR],
  },
  {
    name: "บุคลากรหลายบทบาท ตัวอย่าง2",
    email: "multi.staff.example@nucare.local",
    employeeId: "MULTI-EX-ALL-001",
    role: Role.EXECUTIVE,
    additionalRoles: [
      Role.STUDENT_DEVELOPMENT,
      Role.MENTAL_HEALTH,
      Role.ADVISOR,
      Role.ADMIN,
    ],
  },

  // --- Admin จริงคนเดียว ---
  {
    name: "ผู้ดูแลระบบ ตัวอย่าง",
    email: "adminnucare@gmail.com",
    employeeId: "ADM-EX-001",
    role: Role.ADMIN,
    additionalRoles: [],
    isRealAdmin: true,
  },
];
