import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hospital Management System",
  description: "Hospital Management System developed by Aynam.",
  robots: { index: false, follow: false },
  icons: { icon: "/api/public/logo", shortcut: "/api/public/logo" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
