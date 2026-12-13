/** นโยบาย PDPA ของมหาวิทยาลัยขอนแก่น — ใช้แทนหน้านโยบายในแอป */
export const KKU_PDPA_POLICY_URL =
  "https://pdp.kku.ac.th/policy/680656708694016000?lang=th";

const contactEmail = process.env.NEXT_PUBLIC_PDPA_CONTACT_EMAIL?.trim();
export const PDPA_CONTACT_HREF = contactEmail && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(contactEmail)
  ? `mailto:${contactEmail}`
  : undefined;

export const OPEN_COOKIE_SETTINGS_EVENT = "nucare:open-cookie-settings";
