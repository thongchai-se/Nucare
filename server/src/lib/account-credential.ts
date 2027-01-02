/** ให้ token ก่อน migration ใช้ได้เฉพาะบัญชีที่ยังไม่หมุน credential */
export function isCurrentCredentialVersion(version: unknown, current: number): boolean {
  return (version === undefined ? 0 : version) === current;
}
