import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Discord Gather · Văn phòng ảo",
  description: "Văn phòng ảo pixel 2D dựng từ cấu trúc kênh Discord",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // lets the toolbar respect the iPhone home bar (env(safe-area-inset-*))
  themeColor: "#1e1f22",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
