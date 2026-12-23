import localFont from "next/font/local";

/*
 * เก็บไฟล์ฟอนต์ไว้ในโปรเจกต์ เพราะ next/font/google ดาวน์โหลดจาก Google ทุกครั้งที่ build
 * ถ้าต่อ Google ไม่ได้ การติดตั้งบนเซิร์ฟเวอร์จะหยุดกลางทาง
 *
 * แต่ละฟอนต์แยกไฟล์ไทยกับละติน และใช้ unicode-range บอกว่าตัวอักษรไหนอยู่ไฟล์ใด
 * ฟอนต์สำรองตอนรอโหลดให้มีเฉพาะชุดละตินซึ่งอยู่ท้ายลำดับใน tailwind.config.ts (font-sans) และ globals.css (font-display)
 *
 * Noto Sans Thai เผื่อที่ใต้บรรทัดมากกว่าเหนือบรรทัด หัววรรณยุกต์ที่ซ้อนบนสระ เช่น "ที่" จึงพ้นขอบบนและถูกตัดใน truncate
 * ascent/descent-override ย้ายที่ว่างขึ้นข้างบน 8.5% โดยความสูงรวมเท่าเดิม และต้องตั้งเท่ากันทั้งไฟล์ไทยกับละติน
 */
const notoSansThai = localFont({
  src: "./noto-sans-thai/thai.woff2",
  weight: "300 700",
  variable: "--font-sans-thai",
  adjustFontFallback: false,
  declarations: [
    { prop: "ascent-override", value: "114.6%" },
    { prop: "descent-override", value: "36.5%" },
    { prop: "unicode-range", value: "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC" },
  ],
});

const notoSansLatin = localFont({
  src: "./noto-sans-thai/latin.woff2",
  weight: "300 700",
  variable: "--font-sans-latin",
  declarations: [
    { prop: "ascent-override", value: "114.6%" },
    { prop: "descent-override", value: "36.5%" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const mitrThai = localFont({
  src: [
    { path: "./mitr/thai-400.woff2", weight: "400" },
    { path: "./mitr/thai-500.woff2", weight: "500" },
    { path: "./mitr/thai-600.woff2", weight: "600" },
    { path: "./mitr/thai-700.woff2", weight: "700" },
  ],
  variable: "--font-display-thai",
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC" }],
});

const mitrLatin = localFont({
  src: [
    { path: "./mitr/latin-400.woff2", weight: "400" },
    { path: "./mitr/latin-500.woff2", weight: "500" },
    { path: "./mitr/latin-600.woff2", weight: "600" },
    { path: "./mitr/latin-700.woff2", weight: "700" },
  ],
  variable: "--font-display-latin",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

/** class ที่ประกาศตัวแปรฟอนต์ทั้งหมด ใส่ที่ <body> ของ root layout และ global-error */
export const fontVariables = [notoSansThai, notoSansLatin, mitrThai, mitrLatin].map((font) => font.variable).join(" ");
