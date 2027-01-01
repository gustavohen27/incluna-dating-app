import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./auth.css";
import { InstallAppPrompt } from "./components/install-app-prompt";
import { MobileFooter } from "./components/mobile-footer";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Incluna — meaningful connections",
  description:
    "A new way to discover connections through personality, interests, and shared affinities.",
  applicationName: "Incluna",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Incluna",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/incluna-icon-192.svg", type: "image/svg+xml", sizes: "192x192" },
      { url: "/incluna-icon-512.svg", type: "image/svg+xml", sizes: "512x512" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body><div className="mobile-app-viewport">{children}</div><MobileFooter /><InstallAppPrompt /></body>
    </html>
  );
}
