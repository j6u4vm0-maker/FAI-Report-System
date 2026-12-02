import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'KST FAI 首件與設變尺寸量測報告系統',
  description: '球標標記 · 重點尺寸加框 · 自動公差計算 · 設變前後次報告上下對照 · Prisma 資料庫',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-TW">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
