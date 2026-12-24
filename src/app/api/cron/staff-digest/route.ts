import { NextResponse } from "next/server";

import { sendStaffDigest } from "@/server/services/staff-digest";

export const maxDuration = 60;

/** GET /api/cron/staff-digest: daily. One email to staff listing what is waiting on them. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await sendStaffDigest()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[staff-digest]", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
