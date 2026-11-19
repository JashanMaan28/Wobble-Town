// The WebRTC mesh: a link from me to every other player in my room.
//
// Each link is one RTCPeerConnection with two data channels, both pre-agreed (`negotiated`, fixed
// ids) so neither side waits for the other to announce them: 'r' (reliable, ordered) and 'u'
// (unreliable, unordered, never resent). The player with the larger id makes the offer.
//
// A link starts 'connecting'. When it isn't open RELAY_AFTER ms after it was set up, it becomes
// 'relay': its messages go through the server (`rel`), which costs free-plan budget, so relayed
// unreliable messages are thinned out (newest only, at most every RELAY_FLUSH ms). The connection
// keeps trying in the background and the link turns 'direct' when it comes up. If a direct link goes
// quiet or drops, it turns 'relay' within DEAD_AFTER ms and the offerer tries one ICE restart.
//
// Reliable messages are numbered per receiver (see wire.ts), acknowledged over the direct channel,
// and the unacknowledged ones are sent again over the relay when a direct link drops, so they are
// never lost or reordered whichever path they take.

import type { IceServer, Json, PlayerId } from '../../../shared/protocol';
import type { LinkState, Mesh, MeshEvents, MeshSend, Off } from '../types';
import { TypedEmitter } from '../emitter';
import { defaultTimers, randomHex, type Timers } from '../env';
import {
    Assembler, decodeDirect, decodeRelayItem, encodeDirect, encodeUnreliable,
    relayItem, relayUnreliable, toUnits, type RelayItem, type Unit,
} from './wire';

/** how the mesh reaches the server: the net client sends these as `sig` and `rel` messages */
export interface MeshSignal {
    sig(to: PlayerId, d: Json): void;
    rel(to: PlayerId[], d: Json): void;
}

export interface MeshOptions {
    room: string;
    me: PlayerId;
    iceServers: readonly IceServer[];
    signal: MeshSignal;
    RTCPeerConnection?: typeof RTCPeerConnection;
    timers?: Timers;
    /** ms after setup before a link that isn't open falls back to relay */
    relayAfter?: number;
    /** ms to collect ICE candidates before sending them in one `sig` */
    candidateBatch?: number;
    /** relayed unreliable messages go out at most this often (ms) */
    relayFlush?: number;
    /** ping interval over open direct links (ms) */
    pingEvery?: number;
    /** a direct link that hears nothing for this long counts as dropped (ms) */
    deadAfter?: number;
}

/** the mesh as the net client drives it (the rest of the client sees only `Mesh`) */
export interface MeshControl extends Mesh {
    setPeers(ids: Iterable<PlayerId>): void;
    handleSig(from: PlayerId, d: Json): void;
    handleRel(from: PlayerId, d: Json): void;
    close(): void;
    readonly closed: boolean;
}

type Out = { seq: number; u: Unit };

/** biggest `rel` we build by joining items (the server takes 16 KB per client message) */
const REL_BATCH = 12000;
const EARLY_KEEP = 15000;
const MAX_RESTARTS = 1;
const MAX_REBUILDS = 3;
const REBUILD_AFTER = 5000;

class Link {
    state: LinkState = 'connecting';
    pc: RTCPeerConnection | null = null;
    r: RTCDataChannel | null = null;
    u: RTCDataChannel | null = null;
    remoteK: string | null = null;
    remoteSet = false;
    pendingCands: RTCIceCandidateInit[] = [];
    /** relayed messages that came before we knew which of the peer's links they belong to */
    pendingRel: Json[] = [];
    outCands: RTCIceCandidateInit[] = [];
    candTimer: unknown = null;
    relayTimer: unknown = null;
    ackTimer: unknown = null;
    chain: Promise<void> = Promise.resolve();
    outSeq = 0;
    /** sent over the direct channel, not acknowledged yet */
    unacked: Out[] = [];
    /** waiting for the link to be direct or relay */
    queued: Out[] = [];
    inNext = 0;
    inBuf = new Map<number, Unit>();
    asm = new Assembler();
    rtt = 0;
    lastRecv = 0;
    restarts = 0;
    /** new connections made after the first one broke for good, and when the last one was */
    rebuilds = 0;
    lastRebuild = 0;
    dead = false;
    /** my random id for this link: a peer that sees it change knows I started over */
    readonly k = randomHex(8);
    constructor(readonly id: PlayerId, readonly offerer: boolean) {}
}

export function createMesh(opts: MeshOptions): MeshControl {
    const timers = opts.timers ?? defaultTimers;
    const PC = opts.RTCPeerConnection ?? globalThis.RTCPeerConnection;
    const RELAY_AFTER = opts.relayAfter ?? 5000;
    const CAND_BATCH = opts.candidateBatch ?? 100;
    const RELAY_FLUSH = opts.relayFlush ?? 100;
    const PING_EVERY = opts.pingEvery ?? 1000;
    const DEAD_AFTER = opts.deadAfter ?? 3000;
    const me = opts.me, signal = opts.signal;
    const ev = new TypedEmitter<MeshEvents>();
    const links = new Map<PlayerId, Link>();
    const states = new Map<PlayerId, LinkState>();
    const early = new Map<PlayerId, { at: number; sig: Json[]; rel: Json[] }>();
    let closed = false;
    let waiters: (() => void)[] = [];

    // relayed reliable items wait for the end of the current task, so several sends become one `rel`
    let relQueue: { to: PlayerId[]; item: RelayItem; k: Record<PlayerId, string> }[] = [];
    let relQueued = false;
    // relayed unreliable messages: only the newest per set of receivers
    const unrelPending = new Map<string, { to: PlayerId[]; item: RelayItem; k: Record<PlayerId, string> }>();
    let unrelTimer: unknown = null;
    let lastUnrelFlush = -Infinity;

    const pinger = timers.setInterval(tick, PING_EVERY);

    function setState(l: Link, s: LinkState): void {
        if (l.state === s || l.dead) return;
        const was = l.state;
        l.state = s;
        states.set(l.id, s);
        if (s === 'direct') {
            l.lastRecv = timers.now();
            if (l.relayTimer !== null) { timers.clearTimeout(l.relayTimer); l.relayTimer = null; }
            const q = l.queued; l.queued = [];
            for (const o of q) sendDirect(l, o);
        } else if (s === 'relay') {
            l.lastRebuild = timers.now();
            if (!l.remoteK) {
                // no word from the peer's signaling yet: trust the relay
                const first = l.pendingRel[0] as { k?: Record<PlayerId, Json> } | undefined;
                const k = first?.k?.[me];
                if (typeof k === 'string') adoptRemote(l, k);
            }
            // everything not known to have arrived goes again, over the server, in order
            const again = [...l.unacked, ...l.queued];
            l.unacked = []; l.queued = [];
            for (const o of again) relayReliable([l.id], o.u, { [l.id]: o.seq });
            if (was === 'direct') restartIce(l);
        }
        ev.emit('link', l.id, s);
        checkReady();
    }

    function checkReady(): void {
        for (const l of links.values()) if (l.state === 'connecting') return;
        const w = waiters; waiters = [];
        for (const f of w) f();
    }

    // ---------- links ----------
    function addLink(id: PlayerId): void {
        const l = new Link(id, me > id);
        links.set(id, l);
        states.set(id, 'connecting');
        l.relayTimer = timers.setTimeout(() => { l.relayTimer = null; if (l.state === 'connecting') setState(l, 'relay'); }, RELAY_AFTER);
        try { openPc(l); } catch (e) { console.warn('mesh: no WebRTC', e); l.pc = null; }
        // without WebRTC there's no offer, so say hello some other way: the peer needs my link id
        if (!l.pc) signal.sig(id, { k: l.k });
        ev.emit('link', id, 'connecting');
        const e = early.get(id);
        if (e) {
            early.delete(id);
            for (const d of e.sig) handleSig(id, d);
            for (const d of e.rel) handleRel(id, d);
        }
    }

    function dropLink(l: Link, emit = true): void {
        l.dead = true;
        for (const t of [l.relayTimer, l.candTimer, l.ackTimer]) if (t !== null) timers.clearTimeout(t);
        try { l.pc?.close(); } catch { /* already closed */ }
        links.delete(l.id);
        states.delete(l.id);
        if (emit) ev.emit('link', l.id, 'closed');
    }

    /** the peer started over (left and came back): start our side over too */
    function resetLink(l: Link): Link {
        dropLink(l, false);
        addLink(l.id);
        return links.get(l.id)!;
    }

    /** a new RTCPeerConnection for the link (the first one, or one to replace a broken one) */
    function openPc(l: Link): void {
        if (!PC) return;
        if (l.pc) { try { l.pc.close(); } catch { /* closed */ } }
        l.remoteSet = false; l.pendingCands = []; l.outCands = [];
        const pc = new PC({ iceServers: opts.iceServers.map(s => ({ ...s })) });
        l.pc = pc;
        const r = pc.createDataChannel('r', { negotiated: true, id: 0 });
        const u = pc.createDataChannel('u', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
        r.binaryType = 'arraybuffer'; u.binaryType = 'arraybuffer';
        l.r = r; l.u = u;
        r.onopen = () => { if (!l.dead && l.pc === pc) setState(l, 'direct'); };
        r.onclose = () => { if (!l.dead && l.pc === pc && l.state === 'direct') setState(l, 'relay'); };
        r.onmessage = e => { if (l.pc === pc) onDirect(l, e.data); };
        u.onmessage = e => { if (l.pc === pc) onDirect(l, e.data); };
        pc.onicecandidate = e => {
            if (!e.candidate || l.dead) return;
            l.outCands.push(e.candidate.toJSON());
            if (l.candTimer === null) l.candTimer = timers.setTimeout(() => {
                l.candTimer = null;
                if (l.dead || !l.outCands.length) return;
                const c = l.outCands; l.outCands = [];
                signal.sig(l.id, { k: l.k, c: c as unknown as Json });
            }, CAND_BATCH);
        };
        pc.oniceconnectionstatechange = () => {
            if (l.dead || l.pc !== pc) return;
            const s = pc.iceConnectionState;
            if ((s === 'disconnected' || s === 'failed') && l.state === 'direct') setState(l, 'relay');
            else if (s === 'failed') restartIce(l);
        };
        if (l.offerer) makeOffer(l, false);
    }

    function makeOffer(l: Link, iceRestart: boolean): void {
        const pc = l.pc;
        if (!pc) return;
        l.chain = l.chain.then(async () => {
            const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
            if (l.dead) return;
            await pc.setLocalDescription(offer);
            if (l.dead) return;
            const d = pc.localDescription ?? offer;
            // fresh: a new connection, not a renegotiation of the one the peer has
            const m: { [k: string]: Json } = { k: l.k, sdp: { type: d.type, sdp: d.sdp ?? '' } };
            if (!iceRestart) m.fresh = 1;
            signal.sig(l.id, m);
        }).catch(e => console.warn('mesh: offer failed', e));
    }

    function restartIce(l: Link): void {
        if (!l.offerer || !l.pc || l.restarts >= MAX_RESTARTS || l.dead) return;
        l.restarts++;
        makeOffer(l, true);
    }

    function handleSig(from: PlayerId, d: Json): void {
        if (closed || !d || typeof d !== 'object' || Array.isArray(d)) return;
        let l = links.get(from);
        if (!l) { keepEarly(from, 'sig', d); return; }
        const k = typeof d.k === 'string' ? d.k : null;
        const sdp = d.sdp as { type?: string; sdp?: string } | undefined;
        const hasSdp = !!sdp && typeof sdp === 'object' && (sdp.type === 'offer' || sdp.type === 'answer') && typeof sdp.sdp === 'string';
        if (k && l.remoteK && k !== l.remoteK) {
            // a new offer or answer from a new link: the peer started over, so do we
            if (!hasSdp) return;                  // candidates for a link that's gone
            l = resetLink(l);
            if (sdp!.type === 'answer') return;   // our new link sends its own offer
        }
        if (k && !l.remoteK) adoptRemote(l, k);
        const link = l;
        // the offerer replaced a broken connection: so do we
        if (hasSdp && sdp?.type === 'offer' && d.fresh === 1 && !link.offerer && link.remoteSet) openPc(link);
        const pc = link.pc;
        if (!pc) return;
        if (hasSdp && sdp) {
            const desc: RTCSessionDescriptionInit = { type: sdp.type as RTCSdpType, sdp: sdp.sdp! };
            link.chain = link.chain.then(async () => {
                if (desc.type === 'offer' && link.offerer) return;     // only the larger id offers
                if (desc.type === 'answer' && !link.offerer) return;
                await pc.setRemoteDescription(desc);
                link.remoteSet = true;
                const pend = link.pendingCands; link.pendingCands = [];
                for (const c of pend) await pc.addIceCandidate(c).catch(() => { /* stale */ });
                if (desc.type === 'offer' && !link.dead) {
                    const ans = await pc.createAnswer();
                    await pc.setLocalDescription(ans);
                    const ld = pc.localDescription ?? ans;
                    if (!link.dead) signal.sig(link.id, { k: link.k, sdp: { type: ld.type, sdp: ld.sdp ?? '' } });
                }
            }).catch(e => console.warn('mesh: signaling failed', e));
        }
        if (Array.isArray(d.c)) {
            const cands = d.c as unknown as RTCIceCandidateInit[];
            link.chain = link.chain.then(async () => {
                if (!link.remoteSet) { link.pendingCands.push(...cands); return; }
                for (const c of cands) await pc.addIceCandidate(c).catch(() => { /* stale */ });
            });
        }
    }

    function keepEarly(from: PlayerId, kind: 'sig' | 'rel', d: Json): void {
        const now = timers.now();
        for (const [id, e] of early) if (now - e.at > EARLY_KEEP) early.delete(id);
        let e = early.get(from);
        if (!e) { e = { at: now, sig: [], rel: [] }; early.set(from, e); }
        if (e[kind].length < 50) e[kind].push(d);
    }

    // ---------- receiving ----------
    function onDirect(l: Link, raw: unknown): void {
        if (l.dead) return;
        l.lastRecv = timers.now();
        // anything arriving on the channel means it works (again)
        if (l.state !== 'direct' && l.r?.readyState === 'open') setState(l, 'direct');
        const m = decodeDirect(raw);
        if (!m) return;
        switch (m.k) {
            case 'rel': gotReliable(l, m.seq, m.u, true); break;
            case 'unrel': ev.emit('message', l.id, m.d); break;
            case 'ack': l.unacked = l.unacked.filter(o => o.seq > m.seq); break;
            case 'ping': rawSend(l.r, 'Q' + m.t); break;
            case 'pong': {
                const rtt = timers.now() - Number(m.t);
                if (Number.isFinite(rtt) && rtt >= 0) l.rtt = l.rtt ? l.rtt * 0.7 + rtt * 0.3 : rtt;
                break;
            }
        }
    }

    function gotReliable(l: Link, seq: number, u: Unit, direct: boolean): void {
        if (!Number.isInteger(seq) || seq < l.inNext) return;   // seen already
        if (seq > l.inNext) { if (!l.inBuf.has(seq)) l.inBuf.set(seq, u); }
        else {
            deliver(l, u);
            l.inNext++;
            for (let next = l.inBuf.get(l.inNext); next && !l.dead; next = l.inBuf.get(l.inNext)) {
                l.inBuf.delete(l.inNext);
                deliver(l, next);
                l.inNext++;
            }
        }
        if (direct && l.ackTimer === null) l.ackTimer = timers.setTimeout(() => {
            l.ackTimer = null;
            if (!l.dead && l.inNext > 0) rawSend(l.r, 'A' + (l.inNext - 1));
        }, 30);
    }

    function deliver(l: Link, u: Unit): void {
        const done = l.asm.take(u);
        if (done) ev.emit('message', l.id, done.data);
    }

    function handleRel(from: PlayerId, d: Json): void {
        if (closed || !d || typeof d !== 'object' || Array.isArray(d)) return;
        let l = links.get(from);
        if (!l) { keepEarly(from, 'rel', d); return; }
        const km = d.k && typeof d.k === 'object' && !Array.isArray(d.k) ? d.k[me] : null;
        const k = typeof km === 'string' ? km : null;
        if (!k) return;
        // which link of the peer's is this from? Only signaling says so for sure: until then, wait
        // (once the link has given up waiting, the relay is all there is: take it as it comes)
        if (!l.remoteK) {
            if (l.state === 'connecting') { if (l.pendingRel.length < 200) l.pendingRel.push(d); return; }
            adoptRemote(l, k);
        }
        if (k !== l.remoteK) {
            // stale (meant for my previous link), or the peer started over without us noticing:
            // as the offerer, start a new link; its offer resets the peer's side
            if (l.offerer) resetLink(l);
            return;
        }
        relItems(l, d);
    }

    function adoptRemote(l: Link, k: string): void {
        l.remoteK = k;
        const pend = l.pendingRel; l.pendingRel = [];
        for (const d of pend) if (d && typeof d === 'object' && !Array.isArray(d) && d.k && typeof d.k === 'object' && !Array.isArray(d.k) && d.k[me] === k) relItems(l, d);
    }

    function relItems(l: Link, d: { [k: string]: Json }): void {
        const items = Array.isArray(d.m) ? d.m : [];
        for (const it of items) {
            if (l.dead) return;
            const m = decodeRelayItem(it, me);
            if (!m) continue;
            if (m.k === 'unrel') ev.emit('message', l.id, m.d);
            else gotReliable(l, m.seq, m.u, false);
        }
    }

    // ---------- sending ----------
    function rawSend(dc: RTCDataChannel | null, data: string | Uint8Array): boolean {
        if (!dc || dc.readyState !== 'open') return false;
        try {
            if (typeof data === 'string') dc.send(data);
            else dc.send(data as Uint8Array<ArrayBuffer>);
            return true;
        } catch { return false; }
    }

    function sendDirect(l: Link, o: Out): void {
        l.unacked.push(o);
        if (!rawSend(l.r, encodeDirect(o.seq, o.u))) setState(l, 'relay');
    }

    /** which of my links a relayed message belongs to, per receiver */
    function kOf(to: PlayerId[]): Record<PlayerId, string> {
        const k: Record<PlayerId, string> = {};
        for (const id of to) { const l = links.get(id); if (l) k[id] = l.k; }
        return k;
    }

    function relayReliable(to: PlayerId[], u: Unit, s: Record<PlayerId, number>): void {
        relQueue.push({ to, item: relayItem(u, s), k: kOf(to) });
        if (!relQueued) { relQueued = true; queueMicrotask(flushReliable); }
    }

    function flushReliable(): void {
        relQueued = false;
        const q = relQueue; relQueue = [];
        if (closed) return;
        // join items going to the same receivers into one `rel`, up to REL_BATCH characters
        const groups = new Map<string, { to: PlayerId[]; k: Record<PlayerId, string>; items: RelayItem[]; size: number }[]>();
        for (const { to, item, k } of q) {
            const key = [...to].sort().join(',') + JSON.stringify(k);
            let list = groups.get(key);
            if (!list) { list = []; groups.set(key, list); }
            const size = JSON.stringify(item).length;
            let last = list[list.length - 1];
            if (!last || last.size + size > REL_BATCH) { last = { to, k, items: [], size: 0 }; list.push(last); }
            last.items.push(item); last.size += size;
        }
        for (const list of groups.values()) for (const g of list) signal.rel(g.to, { k: g.k, m: g.items });
    }

    function flushUnreliable(): void {
        unrelTimer = null;
        if (closed || !unrelPending.size) return;
        lastUnrelFlush = timers.now();
        for (const { to, item, k } of unrelPending.values()) signal.rel(to, { k, m: [item] });
        unrelPending.clear();
    }

    function send(data: Json | Uint8Array, o?: MeshSend): void {
        if (closed) return;
        const ids = o?.to === undefined ? [...links.keys()] : typeof o.to === 'string' ? [o.to] : o.to;
        const targets: Link[] = [];
        for (const id of new Set(ids)) { const l = links.get(id); if (l && id !== me) targets.push(l); }
        if (!targets.length) return;
        if (o?.reliable === false) {
            let direct: string | Uint8Array | null = null;
            const relay: PlayerId[] = [];
            for (const l of targets) {
                if (l.state === 'direct') { direct ??= encodeUnreliable(data); rawSend(l.u, direct); }
                else if (l.state === 'relay') relay.push(l.id);
                // connecting: dropped (unreliable messages are sent again soon anyway)
            }
            if (relay.length) {
                relay.sort();
                unrelPending.set(relay.join(','), { to: relay, item: relayUnreliable(data), k: kOf(relay) });
                if (unrelTimer === null) {
                    const wait = Math.max(0, lastUnrelFlush + RELAY_FLUSH - timers.now());
                    if (wait === 0) flushUnreliable();
                    else unrelTimer = timers.setTimeout(flushUnreliable, wait);
                }
            }
            return;
        }
        for (const u of toUnits(data)) {
            const s: Record<PlayerId, number> = {}, relay: PlayerId[] = [];
            for (const l of targets) {
                if (l.dead) continue;
                const out: Out = { seq: l.outSeq++, u };
                if (l.state === 'direct') sendDirect(l, out);
                else if (l.state === 'relay') { s[l.id] = out.seq; relay.push(l.id); }
                else l.queued.push(out);
            }
            if (relay.length) relayReliable(relay, u, s);
        }
    }

    /** the offerer of a relay link whose connection can't come back tries a new one now and then (5 s, 15 s, 45 s) */
    function maybeRebuild(l: Link, now: number): void {
        if (!l.offerer || !l.pc || l.state !== 'relay' || l.rebuilds >= MAX_REBUILDS) return;
        const pc = l.pc;
        const broken = l.r?.readyState === 'closed' || pc.connectionState === 'closed' || pc.connectionState === 'failed'
            || (pc.iceConnectionState === 'failed' && l.restarts >= MAX_RESTARTS);
        if (!broken || now - l.lastRebuild < REBUILD_AFTER * 3 ** l.rebuilds) return;
        l.rebuilds++;
        l.lastRebuild = now;
        openPc(l);
    }

    function tick(): void {
        if (closed) return;
        const now = timers.now();
        for (const l of links.values()) {
            if (l.r?.readyState !== 'open') {
                // closed without telling us (the connection was closed under it)
                if (l.state === 'direct') setState(l, 'relay');
                maybeRebuild(l, now);
                continue;
            }
            rawSend(l.r, 'P' + now);
            if (l.state === 'direct' && now - l.lastRecv > DEAD_AFTER) setState(l, 'relay');
            else if (l.state === 'relay') maybeRebuild(l, now);
        }
    }

    const mesh: MeshControl = {
        room: opts.room,
        links: states,
        get closed() { return closed; },
        on<K extends keyof MeshEvents>(e: K, fn: MeshEvents[K]): Off { return ev.on(e, fn); },
        send,
        ready() {
            return new Promise<void>(res => {
                if (closed) { res(); return; }
                waiters.push(res);
                checkReady();
            });
        },
        ping(id) { return Math.round(links.get(id)?.rtt ?? 0); },
        setPeers(ids) {
            if (closed) return;
            const want = new Set<PlayerId>();
            for (const id of ids) if (id !== me) want.add(id);
            for (const l of [...links.values()]) if (!want.has(l.id)) dropLink(l);
            for (const id of want) if (!links.has(id)) addLink(id);
            checkReady();
        },
        handleSig,
        handleRel,
        close() {
            if (closed) return;
            // reliable messages already handed to the relay still go out
            if (relQueued) flushReliable();
            closed = true;
            timers.clearInterval(pinger);
            if (unrelTimer !== null) timers.clearTimeout(unrelTimer);
            unrelPending.clear();
            for (const l of [...links.values()]) dropLink(l);
            early.clear();
            const w = waiters; waiters = [];
            for (const f of w) f();
            ev.clear();
        },
    };
    return mesh;
}
