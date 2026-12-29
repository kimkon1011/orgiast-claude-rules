import type { ReactNode } from "react";
import { siteMetadata } from "./metadata";

export const metadata = siteMetadata;

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "ORGIAST INC.",
  description:
    "Exhibition booth planning, design, production, construction, and on-site operations — one-stop service for trade shows",
  url: "https://www.orgiast.jp",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Osaka",
    addressRegion: "Osaka",
    addressCountry: "JP",
  },
  areaServed: ["Tokyo", "Osaka"],
  knowsLanguage: "en",
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "Exhibition Booth Services",
    itemListElement: [
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Exhibition Booth Planning & Design",
          description:
            "Clarify exhibition goals and visitor profile, design spatial experiences that drive results",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Exhibition Booth Production & Construction",
          description:
            "From blueprints to materials to on-site build — quality, safety, and cost managed end-to-end",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Exhibition Booth Operation & Support",
          description:
            "On-site operations through post-event review — support throughout the entire exhibition lifecycle",
        },
      },
    ],
  },
};

export default function EnRootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
