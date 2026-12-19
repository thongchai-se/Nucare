import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const readApiProxyTarget = () => process.env.NUCARE_API_PROXY_URL?.trim().replace(/\/+$/, "");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-site",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
];

if (process.env.NODE_ENV === "production") {
  securityHeaders.push({
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  });
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    const kkuPdpaPolicyUrl =
      "https://pdp.kku.ac.th/policy/680656708694016000?lang=th";
    return [
      {
        source: "/dashboard",
        destination: "/",
        permanent: true,
      },
      {
        source: "/dashboard/:path*",
        destination: "/:path*",
        permanent: true,
      },
      {
        source: "/privacy",
        destination: kkuPdpaPolicyUrl,
        permanent: false,
      },
      {
        source: "/privacy/:path*",
        destination: kkuPdpaPolicyUrl,
        permanent: false,
      },
      {
        source: "/terms",
        destination: kkuPdpaPolicyUrl,
        permanent: false,
      },
      {
        source: "/terms/:path*",
        destination: kkuPdpaPolicyUrl,
        permanent: false,
      },
    ];
  },
  async rewrites() {
    const apiProxyTarget = readApiProxyTarget();
    if (!apiProxyTarget) {
      return [];
    }

    return [
      {
        source: "/api/:path*",
        destination: `${apiProxyTarget}/api/:path*`,
      },
    ];
  },
};

export default (phase) => {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return nextConfig;

  // Next กำหนด PORT หลังเปิดพอร์ตจริง แยกไดเรกทอรีเพื่อไม่ให้ dev server ใช้ไฟล์คนละชุดทับกัน
  const port = process.env.PORT;
  const distDir = port && /^\d{1,5}$/.test(port) ? `.next-dev-${port}` : ".next-dev-3000";
  return {
    ...nextConfig,
    distDir,
    // ให้เบราว์เซอร์ใช้ proxy ของ dev server แม้ shell ยังมีค่า API จากงานทดสอบเก่า
    ...(readApiProxyTarget() && { env: { NEXT_PUBLIC_API_URL: "" } }),
  };
};
