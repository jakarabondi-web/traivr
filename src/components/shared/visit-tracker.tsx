"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Tells the site's own counter (/api/t) which page is on screen, and how
 * long it stayed there. Sets no cookie and stores nothing in the browser.
 * See the privacy policy, "Visit statistics".
 */
export function VisitTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    const id = crypto.randomUUID();
    const shownAt = Date.now();
    // Only the first page of a visit has an outside referrer; later ones came from this site.
    const firstPage = !(window as unknown as { __tv?: boolean }).__tv;
    (window as unknown as { __tv?: boolean }).__tv = true;

    const send = (data: object) => {
      const body = JSON.stringify(data);
      // text/plain keeps this a "simple" request: no preflight, and it survives the page closing.
      if (!navigator.sendBeacon?.("/api/t", new Blob([body], { type: "text/plain" }))) {
        void fetch("/api/t", { method: "POST", body, keepalive: true }).catch(() => undefined);
      }
    };
    send({
      id, p: pathname,
      r: firstPage ? document.referrer : "",
      q: firstPage ? window.location.search : "",
      l: navigator.language,
      w: window.innerWidth,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    let visibleMs = 0, since = document.visibilityState === "visible" ? shownAt : 0, reported = false;
    const leave = () => { if (!reported) { reported = true; send({ id, d: visibleMs + (since ? Date.now() - since : 0) }); } };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { if (since) visibleMs += Date.now() - since; since = 0; reported = false; send({ id, d: visibleMs }); reported = true; }
      else { since = Date.now(); reported = false; }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [pathname]);

  return null;
}
