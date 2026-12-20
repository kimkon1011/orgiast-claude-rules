import type { Metadata } from "next";

export const siteMetadata: Metadata = {
  metadataBase: new URL("https://www.orgiast.jp"),
  title: "展示会ブース制作実績 | 株式会社オージャスト",
  description:
    "企画・デザインから施工、現場運営まで。株式会社オージャストの展示会ブース制作実績とサービスをご紹介します。",
  openGraph: {
    title: "展示会ブース制作実績 | 株式会社オージャスト",
    description: "伝えたい価値を、立ち止まりたくなる空間へ。",
    type: "website",
    locale: "ja_JP",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "展示会ブースの空間デザイン" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "展示会ブース制作実績 | 株式会社オージャスト",
    description: "伝えたい価値を、立ち止まりたくなる空間へ。",
    images: ["/og-image.png"],
  },
  alternates: {
    languages: {
      "en": "https://www.orgiast.jp/en",
      "ja": "https://www.orgiast.jp",
    },
  },
};
