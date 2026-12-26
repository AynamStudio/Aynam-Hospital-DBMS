import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Hospital Management System",
  robots: { index: false, follow: false },
};

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return children;
}
