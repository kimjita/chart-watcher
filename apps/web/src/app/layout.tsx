import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "주식 차트 모니터",
  description: "국내 주식 시세와 차트를 확인하는 개인용 모니터",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
