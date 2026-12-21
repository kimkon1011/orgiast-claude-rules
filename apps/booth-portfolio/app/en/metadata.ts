import type { Metadata } from "next";

export const siteMetadata: Metadata = {
  metadataBase: new URL("https://www.orgiast.jp"),
  title: "Exhibition Booth Portfolio | ORGIAST INC.",
  description:
    "From concept design to construction and on-site operation. ORGIAST INC. showcases our exhibition booth portfolio and services for trade shows in Tokyo, Osaka, and across Japan.",
  openGraph: {
    title: "Exhibition Booth Design & Construction | ORGIAST INC.",
    description: "Turn your brand story into a space visitors can't walk past.",
    type: "website",
    locale: "en_US",
    alternateLocale: "ja_JP",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Exhibition booth spatial design by ORGIAST" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Exhibition Booth Design & Construction | ORGIAST INC.",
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