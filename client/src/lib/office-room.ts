/** ข้อความห้องพักอาจารย์ เติมคำว่า "ห้อง" เมื่อเก็บไว้แค่เลข — ว่างคืน null */
export function formatOfficeRoom(raw: string | null | undefined): string | null {
  const room = raw?.trim();
  if (!room) return null;
  return room.startsWith("ห้อง") ? room : `ห้อง ${room}`;
}
