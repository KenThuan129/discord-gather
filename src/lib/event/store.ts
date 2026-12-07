import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_EVENT, type EventConfig } from "./types";

/**
 * Tiny JSON-file store. Works for `npm start` / `npm run dev` on one machine.
 * On serverless hosting (Vercel...) the disk is read-only: swap this for a DB/KV.
 */
const DIR = path.join(process.cwd(), "data");
const EVENT_FILE = path.join(DIR, "event.json");
const VOTES_FILE = path.join(DIR, "votes.json");

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, data: unknown) {
  await mkdir(DIR, { recursive: true });
  await writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

export async function getEvent(): Promise<EventConfig> {
  const saved = await readJson<Partial<EventConfig>>(EVENT_FILE, {});
  return { ...DEFAULT_EVENT, ...saved };
}

export async function saveEvent(e: EventConfig) {
  await writeJson(EVENT_FILE, e);
}

/** votes[awardId][channelId] = list of voter ids (one vote per voter per award). */
type Votes = Record<string, Record<string, string[]>>;

export async function getVotes(): Promise<Votes> {
  return readJson<Votes>(VOTES_FILE, {});
}

export async function castVote(awardId: string, channelId: string, voterId: string) {
  const votes = await getVotes();
  const award = (votes[awardId] ??= {});
  for (const id of Object.keys(award)) award[id] = award[id].filter((v) => v !== voterId);
  (award[channelId] ??= []).push(voterId);
  await writeJson(VOTES_FILE, votes);
  return votes;
}

export async function resetVotes() {
  await writeJson(VOTES_FILE, {});
}

export function tally(votes: Votes) {
  const out: Record<string, Record<string, number>> = {};
  for (const [award, byChannel] of Object.entries(votes)) {
    out[award] = {};
    for (const [ch, voters] of Object.entries(byChannel)) out[award][ch] = voters.length;
  }
  return out;
}

export function isAdmin(req: Request) {
  const key = process.env.ADMIN_KEY?.trim();
  if (!key) return { ok: false, reason: "Chưa đặt ADMIN_KEY trong .env.local" };
  return req.headers.get("x-admin-key") === key ? { ok: true as const } : { ok: false, reason: "Sai mã admin" };
}
