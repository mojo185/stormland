// Rechtstreekse browserverbinding (WebRTC) via Trystero. Openbare relays zorgen alleen voor de
// kennismaking; de partij zelf loopt daarna van toestel naar toestel.

import type { Msg, Transport } from './transport';

const APP_ID = 'mojo185/stormland';

/** Eigen kennismakingsserver, bijvoorbeeld ?relay=ws://localhost:8787 (ook voor tests). */
function ownRelay(): string | null {
  return new URLSearchParams(location.search).get('relay') ?? (import.meta.env.VITE_RELAY_URL as string | undefined) ?? null;
}

export async function openRoom(code: string): Promise<Transport> {
  const relay = ownRelay();
  const base = { appId: APP_ID, password: `stormland-${code}`, identity: 'none' as const };
  const room = relay
    ? (await import('@trystero-p2p/ws-relay')).joinRoom({ ...base, relayConfig: { urls: [relay] } }, code)
    : (await import('trystero')).joinRoom({ ...base, relayConfig: { redundancy: 6, warnOnRelayFailure: false } }, code);
  // Als tekst versturen: klein, voorspelbaar en onafhankelijk van de bibliotheek.
  const action = room.makeAction<string>('m');
  const t: Transport = {
    onMessage: () => {}, onJoin: () => {}, onLeave: () => {}, onProblem: () => {},
    send(msg, to) {
      action.send(JSON.stringify(msg), to ? { target: to } : undefined).catch(() => {});
    },
    close() {
      void room.leave();
    },
  };
  action.onMessage((data, ctx) => {
    let msg: Msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg && typeof msg === 'object') t.onMessage(msg, ctx.peerId);
  });
  room.onPeerJoin(({ peerId }) => t.onJoin(peerId));
  room.onPeerLeave(({ peerId }) => t.onLeave(peerId));
  room.onError((e) => t.onProblem(e.code));
  return t;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % 32]).join('');
}
export function cleanCode(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
