// Peer-to-peer transport. The host's browser is the server; PeerJS's free public
// broker only introduces browsers to each other, then data flows over WebRTC.
import Peer, { DataConnection, PeerOptions } from 'peerjs';

export const PROTOCOL = 1;
const PREFIX = 'lastsignal-v1-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeCode(): string {
  let s = '';
  const buf = new Uint32Array(5);
  crypto.getRandomValues(buf);
  for (const n of buf) s += ALPHABET[n % ALPHABET.length];
  return s;
}
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

/** Lets tests point at a local PeerJS server: ?peerHost=localhost&peerPort=9000 */
function peerOptions(): PeerOptions {
  const q = new URLSearchParams(location.search);
  const host = q.get('peerHost');
  const opts: PeerOptions = { debug: 0 };
  if (host) {
    opts.host = host;
    opts.port = Number(q.get('peerPort') || 9000);
    opts.path = q.get('peerPath') || '/';
    opts.secure = q.get('peerSecure') === '1';
    opts.config = { iceServers: [] }; // local tests need no STUN/TURN
  }
  return opts;
}

export interface Link {
  id: string;
  send(msg: unknown): void;
  close(): void;
  onMessage: (msg: any) => void;
  onClose: () => void;
}

function wrap(conn: DataConnection): Link {
  let closed = false;
  let lastHeard = performance.now();
  const link: Link = {
    id: conn.peer,
    send(msg) { if (!closed && conn.open) { try { conn.send(msg); } catch { /* channel closing */ } } },
    close() { if (!closed) { closed = true; clearInterval(timer); try { conn.close(); } catch { /* ignore */ } link.onClose(); } },
    onMessage: () => {},
    onClose: () => {},
  };
  conn.on('data', d => {
    lastHeard = performance.now();
    const msg = d as any;
    if (msg && msg.t === 'hb') return;
    link.onMessage(msg);
  });
  conn.on('close', () => link.close());
  conn.on('error', () => link.close());
  // Heartbeat: WebRTC can take a long time to notice a vanished peer.
  const timer = setInterval(() => {
    if (closed) return;
    link.send({ t: 'hb' });
    if (performance.now() - lastHeard > 8000) link.close();
  }, 1000);
  return link;
}

export interface HostNet { code: string; onJoin: (l: Link) => void; destroy(): void }

export function hostRoom(): Promise<HostNet> {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      const code = makeCode();
      const peer = new Peer(PREFIX + code, peerOptions());
      const net: HostNet = { code, onJoin: () => {}, destroy: () => peer.destroy() };
      let opened = false;
      peer.on('open', () => { opened = true; resolve(net); });
      peer.on('connection', conn => {
        conn.on('open', () => net.onJoin(wrap(conn)));
      });
      peer.on('error', (err: any) => {
        if (!opened && err?.type === 'unavailable-id' && tries++ < 3) { peer.destroy(); attempt(); return; }
        if (!opened) { peer.destroy(); reject(new Error(describe(err))); }
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    };
    attempt();
  });
}

export function joinRoom(code: string): Promise<{ link: Link; destroy(): void }> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(peerOptions());
    let done = false;
    const fail = (msg: string) => { if (!done) { done = true; peer.destroy(); reject(new Error(msg)); } };
    const timeout = setTimeout(() => fail('Could not reach that room. Check the code and that the host is still in the lobby.'), 15000);
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + normalizeCode(code), { reliable: true, serialization: 'json' });
      conn.on('open', () => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        resolve({ link: wrap(conn), destroy: () => peer.destroy() });
      });
      conn.on('error', () => fail('Connection failed.'));
    });
    peer.on('error', (err: any) => {
      clearTimeout(timeout);
      fail(err?.type === 'peer-unavailable' ? 'No room with that code.' : describe(err));
    });
  });
}

function describe(err: any): string {
  const t = err?.type;
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Could not reach the matchmaking server. Check your internet connection.';
  if (t === 'browser-incompatible') return 'This browser does not support online play.';
  return err?.message || String(err);
}
