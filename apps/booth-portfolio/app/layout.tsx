import type { ReactNode } from "react";
import { LangAttributeSetter } from "@/components/LangAttributeSetter";
import { siteMetadata } from "./metadata";
import "./globals.css";

export const metadata = siteMetadata;

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "株式会社オージャスト",
  description: "展示会ブースの企画・デザインから製作・施工、運営・サポートまでワンストップで提供",
  url: "https://www.orgiast.jp",
  telephone: "+81-6-6977-1008",
  address: {
    "@type": "PostalAddress",
    addressLocality: "大阪市東成区",
    addressRegion: "大阪府",
    addressCountry: "JP",
  },
  areaServed: ["東京", "大阪"],
  knowsLanguage: "ja",
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "展示会ブース制作サービス",
    itemListElement: [
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "展示会ブース 企画・デザイン",
          description: "出展目的と来場者像を整理し、成果につながる空間体験を設計",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "展示会ブース 製作・施工",
          description: "図面から資材、会場施工まで品質・安全・コストを一貫管理",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "展示会ブース 運営・サポート",
          description: "会期中の運営から終了後の振り返りまで現場に寄り添って支援",
        },
      },
    ],
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ja">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body>
        <LangAttributeSetter />
        {children}
      </body>
    </html>
  );
}
