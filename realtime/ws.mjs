// Minimal RFC 6455 WebSocket server (no dependencies).
// Handles: handshake, masked client frames, fragmentation, ping/pong, close.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 8 * 1024 * 1024; // 8 MB (room for small image attachments)

/** Encode a text message as one unmasked server frame, so a broadcast encodes it only once. */
export function textFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x81, len]);
  else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragOpcode = 0;
    this.open = true;
    socket.setNoDelay(true);
    socket.on("data", (d) => this.#onData(d));
    socket.on("close", () => this.#closed());
    socket.on("error", () => this.#closed());
    this.alive = true;
  }

  send(text) {
    if (!this.open) return;
    const payload = Buffer.from(text, "utf8");
    this.#writeFrame(0x1, payload);
  }

  /** Send a frame built once with `textFrame()` (for broadcasts to many sockets). */
  sendFrame(frame) {
    if (!this.open) return;
    try {
      this.socket.write(frame);
    } catch {
      this.#closed();
    }
  }

  /** Bytes queued but not yet flushed; used to skip non-critical updates for slow clients. */
  get buffered() {
    return this.socket.writableLength;
  }

  close(code = 1000) {
    if (!this.open) return;
    const b = Buffer.alloc(2);
    b.writeUInt16BE(code, 0);
    this.#writeFrame(0x8, b);
    this.socket.end();
    this.#closed();
  }

  ping() {
    this.#writeFrame(0x9, Buffer.alloc(0));
  }

  #writeFrame(opcode, payload) {
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this.#closed();
    }
  }

  #closed() {
    if (!this.open) return;
    this.open = false;
    this.emit("close");
  }

  #onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const b = this.buffer;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const opcode = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        const big = b.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return this.close(1009);
        len = Number(big);
        off = 10;
      }
      if (len > MAX_MESSAGE) return this.close(1009);
      const maskLen = masked ? 4 : 0;
      if (b.length < off + maskLen + len) return;
      const mask = masked ? b.subarray(off, off + 4) : null;
      const data = Buffer.from(b.subarray(off + maskLen, off + maskLen + len));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      this.buffer = b.subarray(off + maskLen + len);

      if (opcode === 0x8) return this.close();
      if (opcode === 0x9) {
        this.#writeFrame(0xa, data);
        continue;
      }
      if (opcode === 0xa) {
        this.alive = true;
        continue;
      }
      if (opcode === 0x0) {
        this.fragments.push(data);
      } else {
        this.fragOpcode = opcode;
        this.fragments = [data];
      }
      const total = this.fragments.reduce((s, f) => s + f.length, 0);
      if (total > MAX_MESSAGE) return this.close(1009);
      if (fin) {
        const msg = Buffer.concat(this.fragments);
        this.fragments = [];
        if (this.fragOpcode === 0x1) this.emit("message", msg.toString("utf8"));
      }
    }
  }
}

/** Completes the HTTP upgrade; returns a WsConnection or null. */
export function acceptUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key || (req.headers.upgrade || "").toLowerCase() !== "websocket") {
    socket.destroy();
    return null;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  return new WsConnection(socket);
}
