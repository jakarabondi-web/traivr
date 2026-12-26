import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { breakdownCsv, DIM_LABEL, pagesCsv, parseFilters, toCsv, type Breakdown } from "@/lib/analytics/dashboard";
import { ADMIN_ROLES, type GlobalRole } from "@/lib/permissions/roles";
import { loadDashboard, loadRealtime } from "@/server/services/visit-analytics";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * GET /api/admin/analytics: the numbers behind Admin → Analytics, for staff only.
 *   ?from=&to=&compare=1&f.country=KE…   the report
 *   ?view=realtime                       who is on the site now
 *   ?view=csv&table=country|pages|log|signups|…   one table as a spreadsheet file
 */
export async function GET(request: Request) {
  const session = await auth();
  const roles = (session?.user?.roles ?? []) as GlobalRole[];
  if (!session?.user || !roles.some((r) => ADMIN_ROLES.includes(r))) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  const q = new URL(request.url).searchParams;
  const view = q.get("view");
  if (view === "realtime") return json(await loadRealtime());

  const data = await loadDashboard({ from: q.get("from"), to: q.get("to"), compare: q.get("compare") === "1", filters: parseFilters(q) });
  if (view !== "csv") return json(data);

  const table = q.get("table") ?? "";
  const body = table === "pages" ? pagesCsv(data.pages)
    : table === "log" ? toCsv(["Started (UTC)", "Country", "City", "Device", "Browser", "System", "Channel", "Source", "Entry page", "Exit page", "Pages", "Seconds", "Signed in"],
        data.log.map((v) => [v.start, v.country ?? "", v.city ?? "", v.device, v.browser, v.os, v.channel, v.source, v.entry, v.exit, v.pages, v.seconds, v.member ? "yes" : "no"]))
    : table === "signups" ? toCsv(["Signed up (UTC)", "Name", "Email", "Country", "City", "Device", "Browser", "Came from", "Invited", "Stage"],
        data.signups.map((u) => [u.at, u.name, u.email, u.country ?? "", u.city ?? "", u.device ?? "", u.browser ?? "", u.source ?? "", u.invited ? "yes" : "no", u.stage]))
    : table in data.by ? breakdownCsv(DIM_LABEL[table as Breakdown], data.by[table as Breakdown])
    : null;
  if (body == null) return json({ error: "Unknown table." }, 400);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="traivr-${table}-${data.from}-to-${data.to}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
