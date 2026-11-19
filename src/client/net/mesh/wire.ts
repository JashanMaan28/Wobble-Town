// How mesh messages look on the two paths: a WebRTC data channel ("direct") and the server's
// `rel` message ("relay").
//
// A message passed to send() becomes one or more units. Reliable units carry a sequence number
// per (sender, receiver) pair, so the receiver can put them back in order and drop duplicates no
// matter which path each one took. A message too big for one WebSocket message (the server takes at
// most 16 KB from a client) or one data channel message is split into pieces that are units of their own.
//
// Direct, text (JSON messages, on the channel the message belongs to):
//     R<seq>|<json>               a reliable message
//     C<seq>|<i>|<n>|<piece>      piece i of n of a reliable message's JSON text
//     U<json>                     an unreliable message (unreliable channel)
//     A<seq>                      ack: I have every reliable unit up to <seq>
//     P<t> / Q<t>                 ping / pong (round-trip time and "is this link alive")
// Direct, binary (Uint8Array messages):
//     [1][seq u32 LE][bytes]                  a reliable message
//     [2][bytes]                              an unreliable message (unreliable channel)
//     [3][seq u32][i u16][n u16][bytes]       piece i of n of a reliable message
//
// Relay: the server only forwards JSON, so `rel` carries `{ k: { <receiver id>: <link id> }, m: [item, ...] }`
// where each link id is the sender's random id for its link to that receiver (a new one means the
// sender started over: left and joined again), and each item is
//     { s: { <receiver id>: seq, ... }, j: <json> }          a reliable JSON message
//     { s, b: <base64> }                                     a reliable Uint8Array
//     { s, c: [i, n], p: <text piece> }                      piece of a JSON message's text
//     { s, c: [i, n], b: <base64 piece> }                    piece of a Uint8Array
//     { u: 1, j: <json> } / { u: 1, b: <base64> }           an unreliable message
// So a Uint8Array travels over the relay as base64 text in `b` (4 bytes of text for every 3 bytes
// of data) and comes out the other side as a Uint8Array again. `s` holds one sequence number per
// receiver, which is how one `rel` message reaches several peers.

import type { Json, PlayerId } from '../../../shared/protocol';

export type Unit =
    | { k: 'j'; d: Json }
    | { k: 'b'; d: Uint8Array }
    | { k: 'cj'; i: number; n: number; p: string }
    | { k: 'cb'; i: number; n: number; p: Uint8Array };

/** a JSON message bigger than this many UTF-8 bytes is split */
export const MAX_TEXT_BYTES = 12000;
/** characters per piece of a split JSON text (at most 3 UTF-8 bytes each: under 12 KB, under 16 KB once escaped for relay) */
export const TEXT_PIECE = 4000;
/** bytes per piece of a split Uint8Array (12 KB as base64) */
export const BIN_PIECE = 9000;

const enc = new TextEncoder();

function utf8Len(s: string): number {
    if (s.length * 3 <= MAX_TEXT_BYTES) return s.length;   // can't be too big: skip the work
    return enc.encode(s).length;
}

/** split a message into the units that carry it */
export function toUnits(data: Json | Uint8Array): Unit[] {
    if (data instanceof Uint8Array) {
        if (data.length <= BIN_PIECE) return [{ k: 'b', d: data }];
        const n = Math.ceil(data.length / BIN_PIECE), out: Unit[] = [];
        for (let i = 0; i < n; i++) out.push({ k: 'cb', i, n, p: data.subarray(i * BIN_PIECE, (i + 1) * BIN_PIECE) });
        return out;
    }
    const text = JSON.stringify(data);
    if (text === undefined) return [{ k: 'j', d: null }];
    if (utf8Len(text) <= MAX_TEXT_BYTES) return [{ k: 'j', d: data }];
    const pieces: string[] = [];
    let o = 0;
    while (o < text.length) {
        let end = Math.min(text.length, o + TEXT_PIECE);
        // never cut a surrogate pair in half: a lone half doesn't survive UTF-8
        const c = text.charCodeAt(end - 1);
        if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--;
        pieces.push(text.slice(o, end));
        o = end;
    }
    return pieces.map((p, i) => ({ k: 'cj', i, n: pieces.length, p }));
}

/** puts pieces back together; returns the finished message, or undefined while it waits for more */
export class Assembler {
    private parts: (string | Uint8Array)[] = [];

    take(u: Unit): { data: Json | Uint8Array } | undefined {
        if (u.k === 'j' || u.k === 'b') return { data: u.d };
        if (u.i === 0) this.parts = [];
        this.parts.push(u.p);
        if (u.i < u.n - 1) return undefined;
        const parts = this.parts;
        this.parts = [];
        if (u.k === 'cj') {
            try { return { data: JSON.parse((parts as string[]).join('')) as Json }; } catch { return undefined; }
        }
        let size = 0;
        for (const p of parts) size += (p as Uint8Array).length;
        const out = new Uint8Array(size);
        let o = 0;
        for (const p of parts) { out.set(p as Uint8Array, o); o += (p as Uint8Array).length; }
        return { data: out };
    }
}

// ---------- direct ----------
export type DirectIn =
    | { k: 'rel'; seq: number; u: Unit }
    | { k: 'unrel'; d: Json | Uint8Array }
    | { k: 'ack'; seq: number }
    | { k: 'ping'; t: string }
    | { k: 'pong'; t: string };

export function encodeDirect(seq: number, u: Unit): string | Uint8Array {
    switch (u.k) {
        case 'j': return `R${seq}|${JSON.stringify(u.d) ?? 'null'}`;
        case 'cj': return `C${seq}|${u.i}|${u.n}|${u.p}`;
        case 'b': {
            const out = new Uint8Array(5 + u.d.length);
            out[0] = 1; new DataView(out.buffer).setUint32(1, seq, true); out.set(u.d, 5);
            return out;
        }
        case 'cb': {
            const out = new Uint8Array(9 + u.p.length), v = new DataView(out.buffer);
            out[0] = 3; v.setUint32(1, seq, true); v.setUint16(5, u.i, true); v.setUint16(7, u.n, true); out.set(u.p, 9);
            return out;
        }
    }
}

export function encodeUnreliable(data: Json | Uint8Array): string | Uint8Array {
    if (data instanceof Uint8Array) {
        const out = new Uint8Array(1 + data.length);
        out[0] = 2; out.set(data, 1);
        return out;
    }
    return 'U' + (JSON.stringify(data) ?? 'null');
}

export function decodeDirect(raw: unknown): DirectIn | null {
    if (typeof raw === 'string') {
        const c = raw[0];
        try {
            if (c === 'R') { const bar = raw.indexOf('|'); return { k: 'rel', seq: +raw.slice(1, bar), u: { k: 'j', d: JSON.parse(raw.slice(bar + 1)) as Json } }; }
            if (c === 'C') {
                const a = raw.indexOf('|'), b = raw.indexOf('|', a + 1), d = raw.indexOf('|', b + 1);
                return { k: 'rel', seq: +raw.slice(1, a), u: { k: 'cj', i: +raw.slice(a + 1, b), n: +raw.slice(b + 1, d), p: raw.slice(d + 1) } };
            }
            if (c === 'U') return { k: 'unrel', d: JSON.parse(raw.slice(1)) as Json };
            if (c === 'A') return { k: 'ack', seq: +raw.slice(1) };
            if (c === 'P') return { k: 'ping', t: raw.slice(1) };
            if (c === 'Q') return { k: 'pong', t: raw.slice(1) };
        } catch { return null; }
        return null;
    }
    let buf: Uint8Array;
    if (raw instanceof ArrayBuffer) buf = new Uint8Array(raw);
    else if (ArrayBuffer.isView(raw)) buf = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    else return null;
    if (buf.length < 1) return null;
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    // copy out, so the message doesn't keep (or share) the channel's buffer
    if (buf[0] === 1 && buf.length >= 5) return { k: 'rel', seq: v.getUint32(1, true), u: { k: 'b', d: buf.slice(5) } };
    if (buf[0] === 2) return { k: 'unrel', d: buf.slice(1) };
    if (buf[0] === 3 && buf.length >= 9) return { k: 'rel', seq: v.getUint32(1, true), u: { k: 'cb', i: v.getUint16(5, true), n: v.getUint16(7, true), p: buf.slice(9) } };
    return null;
}

// ---------- relay ----------
export type RelayItem = { [k: string]: Json };

export function relayItem(u: Unit, s: Record<PlayerId, number>): RelayItem {
    switch (u.k) {
        case 'j': return { s, j: u.d };
        case 'b': return { s, b: toB64(u.d) };
        case 'cj': return { s, c: [u.i, u.n], p: u.p };
        case 'cb': return { s, c: [u.i, u.n], b: toB64(u.p) };
    }
}

export function relayUnreliable(data: Json | Uint8Array): RelayItem {
    return data instanceof Uint8Array ? { u: 1, b: toB64(data) } : { u: 1, j: data };
}

export type RelayIn = { k: 'rel'; seq: number; u: Unit } | { k: 'unrel'; d: Json | Uint8Array };

/** one item of a received `rel`, for receiver `me`; null when it isn't for me or is malformed */
export function decodeRelayItem(it: Json, me: PlayerId): RelayIn | null {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return null;
    try {
        if (it.u === 1) {
            if (typeof it.b === 'string') return { k: 'unrel', d: fromB64(it.b) };
            return 'j' in it ? { k: 'unrel', d: it.j! } : null;
        }
        const s = it.s;
        if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
        const seq = s[me];
        if (typeof seq !== 'number') return null;
        const c = it.c;
        if (Array.isArray(c)) {
            const i = Number(c[0]), n = Number(c[1]);
            if (typeof it.p === 'string') return { k: 'rel', seq, u: { k: 'cj', i, n, p: it.p } };
            if (typeof it.b === 'string') return { k: 'rel', seq, u: { k: 'cb', i, n, p: fromB64(it.b) } };
            return null;
        }
        if (typeof it.b === 'string') return { k: 'rel', seq, u: { k: 'b', d: fromB64(it.b) } };
        if ('j' in it) return { k: 'rel', seq, u: { k: 'j', d: it.j! } };
    } catch { return null; }
    return null;
}

export function toB64(u: Uint8Array): string {
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
}

export function fromB64(s: string): Uint8Array {
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
