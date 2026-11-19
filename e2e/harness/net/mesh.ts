// One player of a pretend room, for e2e/mesh.spec.ts: the real mesh and real WebRTC, with a
// BroadcastChannel standing in for the server's `sig` and `rel`.
//
//   mesh.html?me=bb&peers=aa,bb,cc&run=xyz[&fail=1]
//
// fail=1 throws away every ICE candidate this page would send, so its links can't connect directly
// and have to fall back to the relay.

import { createMesh } from '../../../src/client/net/mesh';
import type { Json } from '../../../src/shared/protocol';

const q = new URLSearchParams(location.search);
const me = q.get('me')!;
const peers = (q.get('peers') ?? '').split(',').filter(Boolean);
const fail = q.get('fail') === '1';
const bc = new BroadcastChannel('wt-mesh-' + (q.get('run') ?? 'x'));

type Wire = { kind: 'sig' | 'rel'; from: string; to: string[]; d: Json };
type Got = { from: string; json?: Json; bin?: number[]; at: number };

const got: Got[] = [];
const states: Record<string, string> = {};
const stats = { sig: 0, rel: 0, relBytes: 0, maxRel: 0 };
const pcs: RTCPeerConnection[] = [];

// keep hold of the connections, so a test can kill them
const RealPC = RTCPeerConnection;
class PC extends RealPC {
    constructor(cfg?: RTCConfiguration) { super(cfg); pcs.push(this); }
}

function post(w: Wire): void { bc.postMessage(w); }

/** with fail=1, signaling loses every ICE candidate in both directions, so there is no direct path */
function noCandidates(d: Json): Json | null {
    if (!fail || !d || typeof d !== 'object' || Array.isArray(d)) return d;
    if ('c' in d) return null;
    const sdp = d.sdp as { type: string; sdp: string } | undefined;
    if (sdp) return { ...d, sdp: { ...sdp, sdp: sdp.sdp.split('\r\n').filter(l => !l.startsWith('a=candidate')).join('\r\n') } };
    return d;
}

const mesh = createMesh({
    room: 'test', me, iceServers: [], RTCPeerConnection: PC,
    signal: {
        sig(to, d) {
            const out = noCandidates(d);
            if (out === null) return;
            d = out;
            stats.sig++;
            post({ kind: 'sig', from: me, to: [to], d });
        },
        rel(to, d) {
            const size = JSON.stringify({ t: 'rel', to, d }).length;
            stats.rel++; stats.relBytes += size; stats.maxRel = Math.max(stats.maxRel, size);
            post({ kind: 'rel', from: me, to, d });
        },
    },
});

mesh.on('message', (from, data) => {
    got.push(data instanceof Uint8Array ? { from, bin: [...data], at: performance.now() } : { from, json: data, at: performance.now() });
});
mesh.on('link', (id, s) => { states[id] = s; log(`${id}: ${s}`); });

bc.onmessage = (e: MessageEvent<Wire>) => {
    const w = e.data;
    if (!w.to.includes(me)) return;
    if (w.kind === 'sig') { const d = noCandidates(w.d); if (d !== null) mesh.handleSig(w.from, d); }
    else mesh.handleRel(w.from, w.d);
};

function log(s: string): void { document.getElementById('log')!.textContent += s + '\n'; }

const H = {
    me, got, states, stats,
    start() { mesh.setPeers(peers); },
    ready() { return mesh.ready(); },
    links() { return Object.fromEntries(mesh.links); },
    send(data: Json, to?: string | string[], reliable?: boolean) { mesh.send(data, { to, reliable }); },
    sendBin(bytes: number[], to?: string | string[], reliable?: boolean) { mesh.send(new Uint8Array(bytes), { to, reliable }); },
    /** a binary message of n bytes: byte i is (i * 31) & 255 */
    sendBigBin(n: number, to?: string) { mesh.send(new Uint8Array(n).map((_, i) => (i * 31) & 255), { to }); },
    ping(id: string) { return mesh.ping(id); },
    /** the direct paths die: close every connection this page made */
    kill() { for (const pc of pcs) pc.close(); },
    close() { mesh.close(); },
};
(window as unknown as { H: typeof H }).H = H;
log('ready ' + me);
