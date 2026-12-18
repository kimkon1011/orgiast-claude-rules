import type { ReactNode } from "react";
import { LangAttributeSetter } from "@/components/LangAttributeSetter";
import { siteMetadata } from "./metadata";
import "./globals.css";

export const metadata = siteMetadata;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ja">
      <body>
        <LangAttributeSetter />
        {children}
      </body>
    </html>
  );
}
