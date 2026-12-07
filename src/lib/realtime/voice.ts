import type { RealtimeClient } from "./client";
import type { SignalData } from "./types";

/**
 * Voice/video for one voice channel at a time, as a WebRTC mesh:
 * every member connects directly to every other member, the hub only relays signaling.
 * Good for rooms up to ~8 people. For big stages, swap this for an SFU (LiveKit, mediasoup).
 *
 * Uses the "perfect negotiation" pattern so both sides can add camera/screen at any time.
 */

type Meta = { meta: Record<string, "camera" | "screen"> };
type Signal = SignalData | Meta;

interface PeerConn {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  audio: HTMLAudioElement;
  streams: Map<string, MediaStream>;
  kinds: Record<string, "camera" | "screen">;
  senders: RTCRtpSender[];
}

export interface RemoteMedia {
  peerId: string;
  camera: MediaStream | null;
  screen: MediaStream | null;
}

export interface VoiceSnapshot {
  channelId: string | null;
  mute: boolean;
  deaf: boolean;
  video: boolean;
  screen: boolean;
  camera: MediaStream | null;
  screenStream: MediaStream | null;
  remotes: RemoteMedia[];
  speaking: Set<string>; // peer ids, "me" for local
  error: string | null;
}

function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
  const turn = process.env.NEXT_PUBLIC_TURN_URL;
  if (turn) list.push({ urls: turn, username: process.env.NEXT_PUBLIC_TURN_USER, credential: process.env.NEXT_PUBLIC_TURN_PASS });
  return list;
}

/**
 * What the UI needs from a voice backend. The mesh below is the default;
 * an SFU backend (e.g. LiveKit, for stages with dozens of speakers) implements the same
 * interface and is picked in `createVoice`, so components never change.
 */
export interface VoiceBackend {
  readonly current: string | null;
  subscribe(fn: (s: VoiceSnapshot) => void): () => void;
  join(channelId: string): Promise<void>;
  leave(): void;
  destroy(): void;
  setMute(mute: boolean): void;
  setDeaf(deaf: boolean): void;
  toggleCamera(): Promise<void>;
  toggleScreen(): Promise<void>;
  snapshot(): VoiceSnapshot;
}

/** Pick the voice backend. NEXT_PUBLIC_VOICE=mesh (default). Add "livekit" here when the SFU is set up. */
export function createVoice(rt: RealtimeClient): VoiceBackend {
  switch (process.env.NEXT_PUBLIC_VOICE ?? "mesh") {
    default:
      return new VoiceManager(rt);
  }
}

export class VoiceManager implements VoiceBackend {
  private peers = new Map<string, PeerConn>();
  private mic: MediaStream | null = null;
  private camera: MediaStream | null = null;
  private screen: MediaStream | null = null;
  private channelId: string | null = null;
  private mute = false;
  private deaf = false;
  private error: string | null = null;
  private listeners = new Set<(s: VoiceSnapshot) => void>();
  private audioCtx: AudioContext | null = null;
  private analysers = new Map<string, AnalyserNode>();
  private speaking = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private off: () => void;

  constructor(private rt: RealtimeClient) {
    this.off = rt.on((msg) => {
      if (msg.t === "voice.joined" && msg.channelId === this.channelId) {
        for (const id of msg.peers) this.ensurePeer(id);
      } else if (msg.t === "rtc.signal") {
        this.onSignal(msg.from, msg.data as Signal);
      } else if (msg.t === "voice.state" && this.channelId) {
        // delta: someone left our room (or moved elsewhere)
        if (msg.from === this.channelId && msg.to !== this.channelId) this.dropPeer(msg.id);
      } else if (msg.t === "peer.leave") {
        this.dropPeer(msg.id);
      }
    });
  }

  subscribe(fn: (s: VoiceSnapshot) => void) {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  get current() {
    return this.channelId;
  }

  async join(channelId: string) {
    if (this.channelId === channelId) return;
    this.leave();
    this.channelId = channelId;
    this.error = null;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.mic.getAudioTracks().forEach((t) => (t.enabled = !this.mute));
      this.watchLevel("me", this.mic);
    } catch (e) {
      this.error = "Không mở được micro (cần cho phép quyền micro, và trang phải chạy trên https hoặc localhost). Bạn vẫn nghe được người khác.";
    }
    if (this.channelId !== channelId) return; // left while waiting for permission
    this.rt.send({ t: "voice.join", channelId, mute: this.mute, deaf: this.deaf });
    this.startMeter();
    this.emit();
  }

  leave() {
    if (!this.channelId) return;
    this.rt.send({ t: "voice.leave" });
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    for (const s of [this.mic, this.camera, this.screen]) s?.getTracks().forEach((t) => t.stop());
    this.mic = this.camera = this.screen = null;
    this.channelId = null;
    this.analysers.clear();
    this.speaking.clear();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emit();
  }

  destroy() {
    this.leave();
    this.off();
    this.audioCtx?.close();
  }

  setMute(mute: boolean) {
    this.mute = mute;
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !mute));
    this.rt.send({ t: "voice.update", mute });
    this.emit();
  }

  setDeaf(deaf: boolean) {
    this.deaf = deaf;
    for (const p of this.peers.values()) p.audio.muted = deaf;
    if (deaf && !this.mute) this.setMute(true);
    this.rt.send({ t: "voice.update", deaf });
    this.emit();
  }

  async toggleCamera() {
    if (!this.channelId) return;
    if (this.camera) {
      this.removeStream(this.camera);
      this.camera = null;
    } else {
      try {
        this.camera = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } });
        this.addStream(this.camera, "camera");
      } catch {
        this.error = "Không mở được camera.";
      }
    }
    this.rt.send({ t: "voice.update", video: !!this.camera });
    this.emit();
  }

  async toggleScreen() {
    if (!this.channelId) return;
    if (this.screen) {
      this.removeStream(this.screen);
      this.screen = null;
    } else {
      try {
        this.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        this.screen.getVideoTracks()[0].addEventListener("ended", () => {
          if (this.screen) {
            this.removeStream(this.screen);
            this.screen = null;
            this.rt.send({ t: "voice.update", screen: false });
            this.emit();
          }
        });
        this.addStream(this.screen, "screen");
      } catch {
        /* user cancelled */
      }
    }
    this.rt.send({ t: "voice.update", screen: !!this.screen });
    this.emit();
  }

  // ---------- peers ----------

  private ensurePeer(id: string): PeerConn {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.deaf;
    p = {
      pc,
      polite: (this.rt.me ?? "") < id,
      makingOffer: false,
      ignoreOffer: false,
      audio,
      streams: new Map(),
      kinds: {},
      senders: [],
    };
    this.peers.set(id, p);
    const peer = p;

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.signal(id, { description: pc.localDescription!.toJSON() });
      } catch {
        /* renegotiation race, the other side will retry */
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = (e) => this.signal(id, { candidate: e.candidate ? e.candidate.toJSON() : null });
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      peer.streams.set(stream.id, stream);
      if (e.track.kind === "audio") {
        audio.srcObject = stream;
        audio.play().catch(() => {});
        this.watchLevel(id, stream);
      }
      e.track.addEventListener("ended", () => this.emit());
      stream.addEventListener("removetrack", () => {
        if (!stream.getTracks().length) peer.streams.delete(stream.id);
        this.emit();
      });
      this.emit();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce();
    };

    if (this.mic) for (const t of this.mic.getTracks()) peer.senders.push(pc.addTrack(t, this.mic));
    else pc.addTransceiver("audio", { direction: "recvonly" });
    for (const [s, kind] of [
      [this.camera, "camera"],
      [this.screen, "screen"],
    ] as const) {
      if (s) this.addStreamTo(peer, id, s, kind);
    }
    return peer;
  }

  private dropPeer(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    this.peers.delete(id);
    this.analysers.delete(id);
    this.speaking.delete(id);
    this.emit();
  }

  private signal(to: string, data: Signal) {
    this.rt.send({ t: "rtc.signal", to, data });
  }

  private async onSignal(from: string, data: Signal) {
    if (!this.channelId) return;
    const p = this.ensurePeer(from);
    const pc = p.pc;
    try {
      if ("meta" in data) {
        Object.assign(p.kinds, data.meta);
        this.emit();
      } else if ("description" in data) {
        const d = data.description;
        const collision = d.type === "offer" && (p.makingOffer || pc.signalingState !== "stable");
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await pc.setRemoteDescription(d);
        if (d.type === "offer") {
          await pc.setLocalDescription();
          this.signal(from, { description: pc.localDescription!.toJSON() });
        }
      } else if ("candidate" in data) {
        try {
          await pc.addIceCandidate(data.candidate ?? undefined);
        } catch (e) {
          if (!p.ignoreOffer) throw e;
        }
      }
    } catch (e) {
      console.warn("[voice] signal error", e);
    }
  }

  private addStream(stream: MediaStream, kind: "camera" | "screen") {
    for (const [id, p] of this.peers) this.addStreamTo(p, id, stream, kind);
  }

  private addStreamTo(p: PeerConn, id: string, stream: MediaStream, kind: "camera" | "screen") {
    this.signal(id, { meta: { [stream.id]: kind } });
    for (const t of stream.getTracks()) p.senders.push(p.pc.addTrack(t, stream));
  }

  private removeStream(stream: MediaStream) {
    const tracks = new Set(stream.getTracks());
    for (const p of this.peers.values()) {
      for (const s of p.senders) {
        if (s.track && tracks.has(s.track)) {
          try {
            p.pc.removeTrack(s);
          } catch {}
        }
      }
      p.senders = p.senders.filter((s) => s.track && !tracks.has(s.track));
    }
    stream.getTracks().forEach((t) => t.stop());
  }

  // ---------- speaking indicator ----------

  private watchLevel(id: string, stream: MediaStream) {
    if (!stream.getAudioTracks().length) return;
    try {
      this.audioCtx ??= new AudioContext();
      const src = this.audioCtx.createMediaStreamSource(stream);
      const an = this.audioCtx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      this.analysers.set(id, an);
    } catch {}
  }

  private startMeter() {
    if (this.timer) return;
    const buf = new Uint8Array(256);
    this.timer = setInterval(() => {
      let changed = false;
      for (const [id, an] of this.analysers) {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += (v - 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        const talking = rms > 6 && !(id === "me" && this.mute);
        if (talking !== this.speaking.has(id)) {
          if (talking) this.speaking.add(id);
          else this.speaking.delete(id);
          changed = true;
        }
      }
      if (changed) this.emit();
    }, 120);
  }

  // ---------- state ----------

  snapshot(): VoiceSnapshot {
    const remotes: RemoteMedia[] = [];
    for (const [id, p] of this.peers) {
      let camera: MediaStream | null = null;
      let screen: MediaStream | null = null;
      for (const [sid, s] of p.streams) {
        if (!s.getVideoTracks().some((t) => t.readyState === "live")) continue;
        if (p.kinds[sid] === "screen") screen = s;
        else camera = s;
      }
      remotes.push({ peerId: id, camera, screen });
    }
    return {
      channelId: this.channelId,
      mute: this.mute,
      deaf: this.deaf,
      video: !!this.camera,
      screen: !!this.screen,
      camera: this.camera,
      screenStream: this.screen,
      remotes,
      speaking: new Set(this.speaking),
      error: this.error,
    };
  }

  private emit() {
    const s = this.snapshot();
    this.listeners.forEach((l) => l(s));
  }
}
