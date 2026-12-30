"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function LangAttributeSetter() {
  const pathname = usePathname();

  useEffect(() => {
    const lang = pathname.startsWith("/en") ? "en" : "ja";
    document.documentElement.lang = lang;
  }, [pathname]);

  return null;
}