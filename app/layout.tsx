import type { Metadata } from "next";
import { Cinzel, Noto_Sans_JP } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({
  variable: "--font-western",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const notoSansJp = Noto_Sans_JP({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Wild West Duel",
  description: "WebSocketで遊ぶリアルタイム早撃ちガンマンゲーム",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className={`${cinzel.variable} ${notoSansJp.variable}`}>
        {children}
      </body>
    </html>
  );
}
