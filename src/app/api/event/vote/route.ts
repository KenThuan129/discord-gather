import { NextResponse } from "next/server";
import { castVote, getEvent, getVotes, tally } from "@/lib/event/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(tally(await getVotes()), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { awardId?: string; channelId?: string; voterId?: string } | null;
  if (!body?.awardId || !body.channelId || !body.voterId) {
    return NextResponse.json({ error: "Thiếu awardId/channelId/voterId" }, { status: 400 });
  }
  const event = await getEvent();
  if (!event.votingOpen) return NextResponse.json({ error: "Cổng bình chọn đã đóng" }, { status: 403 });
  const award = event.awards.find((a) => a.id === body.awardId);
  if (!award) return NextResponse.json({ error: "Không có hạng mục này" }, { status: 404 });
  if (award.nominees.length && !award.nominees.includes(body.channelId)) {
    return NextResponse.json({ error: "Booth không thuộc đề cử" }, { status: 400 });
  }
  return NextResponse.json(tally(await castVote(body.awardId, body.channelId, body.voterId.slice(0, 64))));
}
