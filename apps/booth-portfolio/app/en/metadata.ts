import type { Metadata } from "next";

export const siteMetadata: Metadata = {
  metadataBase: new URL("https://www.orgiast.jp"),
  title: "Exhibition Booth Design & Construction Tokyo & Osaka | ORGIAST INC.",
  description:
    "Exhibition booth design, construction, and on-site operations in Tokyo and Osaka. ORGIAST INC. delivers end-to-end trade show booth services — from concept to show floor.",
  openGraph: {
    title: "Exhibition Booth Design & Construction Tokyo & Osaka | ORGIAST INC.",
    description: "Turn your brand story into a space visitors can't walk past.",
    type: "website",
    locale: "en_US",
    alternateLocale: "ja_JP",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Exhibition booth spatial design by ORGIAST" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Exhibition Booth Design & Construction Tokyo & Osaka | ORGIAST INC.",
    description: "Turn your brand story into a space visitors can't walk past.",
    images: ["/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    languages: {
      "ja": "https://www.orgiast.jp",
      "en": "https://www.orgiast.jp/en",
    },
  },
};
