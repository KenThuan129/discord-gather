/**
 * Build-time switches.
 * NEXT_PUBLIC_STATIC=1  → static demo (GitHub Pages): no API routes, no realtime server;
 *                          the map uses the sample server and the default event.
 * NEXT_PUBLIC_BASE_PATH → URL prefix when hosted under a sub-path, e.g. "/discord-gather".
 */
export const STATIC_DEMO = process.env.NEXT_PUBLIC_STATIC === "1";
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Path to a file in /public, with the base path applied. */
export const asset = (p: string) => BASE_PATH + p;
