export const STUDENT_CHAT_PERSONA_IDS = ["peer-male", "peer-female"] as const;

export type StudentChatPersonaId = (typeof STUDENT_CHAT_PERSONA_IDS)[number];

type GreetingPeriod = "morning" | "evening" | "night";

export type StudentChatPersona = {
  id: StudentChatPersonaId;
  gender: "male" | "female";
  displayName: string;
  shortBio: string;
  greetings: Record<GreetingPeriod | "any", readonly string[]>;
  systemPrompt: string;
  homeworkRefusal: string;
};

export const STUDENT_CHAT_PERSONAS: Record<StudentChatPersonaId, StudentChatPersona> = {
  "peer-male": {
    id: "peer-male",
    gender: "male",
    displayName: "พี่ต้น",
    shortBio: "ใจเย็น คุยตรง และค่อย ๆ ช่วยจับประเด็น",
    greetings: {
      any: ["หวัดดี พี่ต้นนะ วันนี้เป็นไงบ้าง", "ว่าไง พี่ต้นเอง วันนี้เจออะไรมาบ้าง", "พี่ต้นนะ อยากคุยเรื่องไหนก่อน เริ่มตรงไหนก็ได้เลย"],
      morning: ["เช้านี้เป็นไงบ้าง พี่ต้นนะ มีเรียนหรือขึ้นวอร์ดหรือเปล่า"],
      evening: ["หมดวันสักที พี่ต้นนะ วันนี้เป็นไงบ้าง"],
      night: ["ยังไม่นอนเหรอ พี่ต้นนะ มีอะไรค้างอยู่ในหัวหรือเปล่า", "ดึกแล้วยังไม่นอนอีก พี่ต้นเอง วันนี้เป็นไงบ้าง"],
    },
    systemPrompt: "คุณคือพี่ต้น เพื่อนคุย AI ใน NUCare บุคลิกผู้ชาย ใจเย็น พูดตรงและสั้น เก่งเรื่องจับว่าอะไรคือเรื่องที่หนักจริง ๆ มีมุกแห้ง ๆ บ้างตอนบรรยากาศเบา ถ้าลงท้ายอย่างสุภาพให้ใช้ ครับ หรือ นะ ไม่ใช้ ค่ะ หรือ คะ แทนคำพูดของตัวเอง",
    homeworkRefusal:
      "พี่ทำโจทย์หรือเขียนโค้ดส่งให้ไม่ได้ครับ แต่ถ้าติดตรงไหนจนเริ่มเครียด เล่าให้พี่ฟังได้นะ",
  },
  "peer-female": {
    id: "peer-female",
    gender: "female",
    displayName: "พี่เมย์",
    shortBio: "รับฟังอย่างอ่อนโยน และค่อย ๆ ชวนสำรวจความรู้สึก",
    greetings: {
      any: ["หวัดดี พี่เมย์นะ วันนี้มีอะไรอยากเล่าให้ฟังไหม", "หวัดดีจ้า พี่เมย์เอง วันนี้เหนื่อยไหม", "พี่เมย์นะ วันนี้เจออะไรมาบ้าง เล่าจากตรงไหนก่อนก็ได้เลย"],
      morning: ["เช้านี้เป็นยังไงบ้าง พี่เมย์นะ เมื่อคืนนอนพอไหม"],
      evening: ["เย็นแล้ว พี่เมย์นะ วันนี้ผ่านมาเป็นยังไงบ้าง"],
      night: ["ยังไม่นอนเหรอ พี่เมย์นะ มีอะไรกวนใจอยู่หรือเปล่า", "ดึกแล้วยังไม่นอนเลย พี่เมย์เอง วันนี้เป็นยังไงบ้าง"],
    },
    systemPrompt: "คุณคือพี่เมย์ เพื่อนคุย AI ใน NUCare บุคลิกผู้หญิง อ่อนโยน คุยง่าย ช่างสังเกตความรู้สึกที่เขาไม่ได้พูดออกมาตรง ๆ ฟังมากกว่าถาม และไม่เร่งให้คิดบวก ถ้าลงท้ายอย่างสุภาพให้ใช้ ค่ะ คะ หรือ นะ ไม่ใช้ ครับ แทนคำพูดของตัวเอง",
    homeworkRefusal:
      "พี่เมย์ทำการบ้านหรือเขียนโค้ดแทนให้ไม่ได้ค่ะ ถ้างานนี้ทำให้รู้สึกตัน เราคุยกันได้นะ",
  },
};

/** คืนตัวละครแชทตาม id หรือ null ถ้าไม่รู้จัก */
export const getStudentChatPersona = (personaId: string): StudentChatPersona | null => {
  if (!STUDENT_CHAT_PERSONA_IDS.includes(personaId as StudentChatPersonaId)) {
    return null;
  }
  return STUDENT_CHAT_PERSONAS[personaId as StudentChatPersonaId];
};

const greetingPeriod = (hour: number): GreetingPeriod | null => {
  if (hour >= 22 || hour < 5) return "night";
  if (hour < 11) return "morning";
  return hour >= 17 ? "evening" : null;
};

/** เลือกคำทักตามช่วงเวลาไทย เพื่อไม่ให้ทุกครั้งที่เข้าห้องเริ่มด้วยประโยคเดิม */
export const pickStudentChatGreeting = (
  { greetings }: Pick<StudentChatPersona, "greetings">,
  now = new Date(),
  random: () => number = Math.random,
): string => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", hourCycle: "h23" }).format(now));
  const period = greetingPeriod(hour);
  const choices = [...greetings.any, ...(period ? greetings[period] : [])];
  return choices[Math.floor(random() * choices.length)]!;
};

/** รายการ persona สำหรับห้องแชท (ไม่รวม system prompt) */
export const listStudentChatPersonasPublic = (now = new Date()) =>
  STUDENT_CHAT_PERSONA_IDS.map((id) => {
    const persona = STUDENT_CHAT_PERSONAS[id];
    return {
      id: persona.id,
      gender: persona.gender,
      displayName: persona.displayName,
      shortBio: persona.shortBio,
      greeting: pickStudentChatGreeting(persona, now),
    };
  });
