import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Next Agent PM",
  description: "Next 单体单 Agent 需求拆解助手"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
