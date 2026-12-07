import type { RtUser, ServerMsg } from "./types";

type Handler = (msg: ServerMsg) => void;

/** WebSocket client with auto-reconnect. Sends `hello` on every (re)connect. */
export class RealtimeClient {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private statusHandlers = new Set<(s: "connecting" | "open" | "closed") => void>();
  private retry = 0;
  private stopped = false;
  private queue: string[] = [];
  me: string | null = null;

  constructor(
    private getHello: () => { user: RtUser; space: string; x: number; y: number },
    private url = typeof location !== "undefined" ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws` : "",
  ) {}

  connect() {
    this.stopped = false;
    this.emitStatus("connecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ t: "hello", ...this.getHello() }));
      for (const q of this.queue.splice(0)) ws.send(q);
      this.emitStatus("open");
    };
    ws.onmessage = (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.t === "welcome") this.me = msg.you;
      this.handlers.forEach((h) => h(msg));
    };
    ws.onclose = (e) => {
      this.ws = null;
      this.emitStatus("closed");
      if (this.stopped || e.code === 4000) return; // 4000 = opened in another tab
      const delay = Math.min(10000, 500 * 2 ** this.retry++);
      setTimeout(() => !this.stopped && this.connect(), delay);
    };
  }

  close() {
    this.stopped = true;
    this.ws?.close();
  }

  send(msg: Record<string, unknown> & { t: string }) {
    const s = JSON.stringify(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(s);
    else if (msg.t.startsWith("chat.")) this.queue.push(s); // keep chat while reconnecting
  }

  on(h: Handler) {
    this.handlers.add(h);
    return () => {
      this.handlers.delete(h);
    };
  }

  onStatus(h: (s: "connecting" | "open" | "closed") => void) {
    this.statusHandlers.add(h);
    return () => {
      this.statusHandlers.delete(h);
    };
  }

  private emitStatus(s: "connecting" | "open" | "closed") {
    this.statusHandlers.forEach((h) => h(s));
  }
}
