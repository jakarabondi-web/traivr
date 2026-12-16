import { appUrl } from "@/lib/app-url";
import { openApi } from "@/lib/api/reference";

export const dynamic = "force-dynamic";

/** Machine-readable description of the API, for client generators and tools. */
export function GET() {
  return Response.json(openApi(appUrl()), { headers: { "Cache-Control": "public, max-age=3600" } });
}
