import { AuthProvider } from "@/context/auth.context";
import { SiteSettingsProvider } from "@/context/site-settings.context";
import CookieConsentPopup from "@/components/cookie-consent-popup";
import { GoogleAnalytics } from "@/components/google-analytics";
import { DocumentLoadingBoundary } from "@/components/ui/document-loading-boundary";
import { rootMetadata } from "@/lib/site-metadata";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata = rootMetadata;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body className={`${fontVariables} min-h-screen bg-background font-sans text-foreground antialiased`}>
        <AuthProvider>
          <SiteSettingsProvider>
            <GoogleAnalytics />
            <DocumentLoadingBoundary>
              <a
                href="#main-content"
                className="sr-only fixed left-4 top-4 z-[250] rounded-lg bg-white px-4 py-2 text-sm font-semibold text-blue-700 shadow-lg focus:not-sr-only"
              >
                ข้ามไปยังเนื้อหาหลัก
              </a>
              {children}
              <CookieConsentPopup />
            </DocumentLoadingBoundary>
          </SiteSettingsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
