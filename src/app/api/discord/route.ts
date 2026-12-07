import { NextResponse } from "next/server";
import { fetchDiscordSnapshot } from "@/lib/discord/fetchGuild";
import { getMockSnapshot } from "@/lib/discord/mock";
import type { DiscordSnapshot } from "@/lib/discord/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: DiscordSnapshot } | null = null;

/**
 * GET /api/discord
 *   ?source=mock   force the sample data
 *   ?refresh=1     ignore the cache
 *   ?download=1    return as a .json file
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  const ttl = Number(process.env.DISCORD_CACHE_SECONDS ?? 60) * 1000;

  let data: DiscordSnapshot;
  if (url.searchParams.get("source") === "mock" || !token || !guildId) {
    data = getMockSnapshot();
  } else if (cache && Date.now() - cache.at < ttl && !url.searchParams.has("refresh")) {
    data = cache.data;
  } else {
    try {
      data = await fetchDiscordSnapshot(token, guildId);
      cache = { at: Date.now(), data };
    } catch (e) {
      data = getMockSnapshot();
      data.warnings = [`Không đọc được Discord (${(e as Error).message}). Đang hiện dữ liệu mẫu.`];
    }
  }

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (url.searchParams.has("download")) {
    headers["Content-Disposition"] = `attachment; filename="discord-snapshot-${data.guild.id}.json"`;
  }
  return NextResponse.json(data, { headers });
}
