export type StudentChatPersonaId = "peer-male" | "peer-female";

export const STUDENT_CHAT_PORTRAITS: Record<StudentChatPersonaId, string> = {
  "peer-male": "/student-chat/persona-peer-male-editorial.webp",
  "peer-female": "/student-chat/persona-peer-female-editorial.webp",
};

export type StudentChatPersona = {
  id: StudentChatPersonaId;
  gender: "male" | "female";
  displayName: string;
  shortBio: string;
  greeting: string;
};

export type StudentChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** มีเฉพาะข้อความของนักศึกษาที่ยังไม่ได้คำตอบ */
  delivery?: "waiting" | "sending" | "failed";
};

export const STUDENT_CHAT_PERSONA_STORAGE_KEY = "nucare_student_chat_persona";

/** อาจารย์ที่โทรหาได้เมื่อพบความเสี่ยงสูง แอดมินเป็นผู้ตั้ง */
export type ChatCounselor = { name: string; phone: string };
