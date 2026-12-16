import { appUrl } from "@/lib/app-url";
import { brand } from "@/config/brand";

/** Where to report a security problem (RFC 9116). */
export function GET() {
  const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
  return new Response(`Contact: mailto:${brand.supportEmail}\nExpires: ${expires}\nPreferred-Languages: en\nPolicy: ${appUrl()}/security\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
