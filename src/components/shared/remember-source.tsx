"use client";

import { useEffect } from "react";

import { SOURCE_COOKIE, SOURCE_DAYS, sourceFromUrl } from "@/lib/signup-source";

/** Remembers the first tagged link someone arrives by, so the right person or campaign gets the credit. */
export function RememberSource() {
  useEffect(() => {
    const source = sourceFromUrl(new URLSearchParams(window.location.search));
    if (!source || document.cookie.includes(`${SOURCE_COOKIE}=`)) return;
    document.cookie = `${SOURCE_COOKIE}=${encodeURIComponent(source)}; path=/; max-age=${SOURCE_DAYS * 86_400}; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
  }, []);
  return null;
}
