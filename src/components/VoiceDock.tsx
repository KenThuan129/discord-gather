"use client";

import { useEffect, useRef } from "react";
import type { RtPeer } from "@/lib/realtime/types";
import type { VoiceSnapshot } from "@/lib/realtime/voice";

function Video({ stream, muted = true, mirror = false }: { stream: MediaStream; muted?: boolean; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} style={mirror ? { transform: "scaleX(-1)" } : undefined} />;
}

/** Video/screen tiles shown above the map while in a voice channel (like Gather's top bar). */
export default function VoiceDock({
  voice,
  peers,
  myName,
  channelName,
}: {
  voice: VoiceSnapshot;
  peers: Map<string, RtPeer>;
  myName: string;
  channelName: string;
}) {
  if (!voice.channelId) return null;
  const tiles: { key: string; name: string; stream: MediaStream | null; screen?: boolean; me?: boolean; speaking: boolean; mute?: boolean }[] = [];
  tiles.push({ key: "me", name: myName, stream: voice.camera, me: true, speaking: voice.speaking.has("me"), mute: voice.mute });
  if (voice.screenStream) tiles.push({ key: "me-screen", name: `${myName} (màn hình)`, stream: voice.screenStream, screen: true, me: true, speaking: false });
  for (const r of voice.remotes) {
    const p = peers.get(r.peerId);
    const name = p?.user.name ?? "…";
    tiles.push({ key: r.peerId, name, stream: r.camera, speaking: voice.speaking.has(r.peerId), mute: p?.voice?.mute });
    if (r.screen) tiles.push({ key: `${r.peerId}-screen`, name: `${name} (màn hình)`, stream: r.screen, screen: true, speaking: false });
  }
  const hasScreen = tiles.some((t) => t.screen);

  return (
    <div className={`voice-dock ${hasScreen ? "with-screen" : ""}`}>
      <div className="vd-title">
        <span className="vd-live">●</span> Kênh thoại: {channelName}
      </div>
      <div className="vd-tiles">
        {tiles.map((t) => (
          <div key={t.key} className={`vd-tile ${t.speaking ? "speaking" : ""} ${t.screen ? "screen" : ""}`}>
            {t.stream ? (
              <Video stream={t.stream} mirror={t.me && !t.screen} />
            ) : (
              <div className="vd-noimg">{t.name.charAt(0).toUpperCase()}</div>
            )}
            <span className="vd-name">
              {t.mute ? "🔇 " : ""}
              {t.name}
            </span>
          </div>
        ))}
      </div>
      {voice.error && <div className="vd-error">{voice.error}</div>}
    </div>
  );
}
