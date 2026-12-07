import { NextResponse } from "next/server";
import { getEvent, isAdmin, resetVotes, saveEvent } from "@/lib/event/store";
import { validateEvent, type EventConfig } from "@/lib/event/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getEvent(), { headers: { "Cache-Control": "no-store" } });
}

/** ADMIN only: header x-admin-key must equal ADMIN_KEY. Body = EventConfig (+ optional resetVotes). */
export async function PUT(req: Request) {
  const auth = isAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.reason }, { status: 401 });
  const body = (await req.json().catch(() => null)) as (EventConfig & { resetVotes?: boolean }) | null;
  const err = validateEvent(body);
  if (err || !body) return NextResponse.json({ error: err }, { status: 400 });
  const { resetVotes: reset, ...config } = body;
  try {
    await saveEvent(config);
    if (reset) await resetVotes();
  } catch (e) {
    return NextResponse.json({ error: `Không ghi được file: ${(e as Error).message}` }, { status: 500 });
  }
  return NextResponse.json(config);
}
