import type { Metadata, Viewport } from "next";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./globals.css";
import "./workspace-theme.css";
import { MARKETING_URL } from "@/lib/public-urls";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import PWARegistration from "@/components/PWARegistration";
import AstryxThemeProvider from "./AstryxThemeProvider";

export const metadata: Metadata = {
  metadataBase: new URL(MARKETING_URL),
  applicationName: "Mohasib",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/favicon.png",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mohasib",
  },
  formatDetection: {
    telephone: false,
  },
  title: "Mohasib — Comptabilité IA pour entrepreneurs marocains",
  description:
    "Factures, TVA, Paie et comptable dédié. Conçu pour les PME marocaines.",
  openGraph: {
    title: "Mohasib — Comptabilité IA pour entrepreneurs marocains",
    description:
      "Factures, TVA, Paie et comptable dédié. Conçu pour les PME marocaines.",
    type: "website",
    images: [
      {
        url: "/og-image-2026.png",
        width: 1920,
        height: 1080,
        alt: "Mohasib AI",
      }
    ],
    locale: "fr_MA",
    siteName: "Mohasib AI",
  },
  
  twitter: {
    card: "summary_large_image",
    title: "Mohasib — Comptabilité IA pour entrepreneurs marocains",
    description: "Factures, TVA, Paie et comptable dédié. Conçu pour les PME marocaines.",
    images: ["/og-image-2026.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FDFBF6",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body suppressHydrationWarning style={{ fontFamily: "var(--font-jakarta), sans-serif" }}>
        <script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.theme=localStorage.getItem('mohasib-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch{}` }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify([organizationJsonLd, websiteJsonLd]) }}
        />
        <AstryxThemeProvider>{children}</AstryxThemeProvider>
        <PWARegistration />
        <PWAInstallPrompt />
      </body>
    </html>
  );
}
