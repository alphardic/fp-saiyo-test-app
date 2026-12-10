import type { Metadata } from "next";
import "./globals.css";
import SiteTopbar from "@/components/SiteTopbar";

export const metadata: Metadata = {
  title: "金融リテラシーチェックテスト",
  description: "Supported by Alpha Financial Planners",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>
        <SiteTopbar />
        {children}
      </body>
    </html>
  );
}