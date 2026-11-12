// Binary WebSocket frames: town movement.
//
// The server never looks inside a movement payload. It keeps each player's newest payload and
// passes it on, so the payload format (townMove.ts) can change without touching the server.
//
//   client -> server:  [FRAME_MOVE][flags][payload ...]
//   server -> client:  [FRAME_MOVE] then, for each player that moved:  [n: u16 LE][len: u8][payload ...]

export const FRAME_MOVE = 1;
/** the player has stopped: this is where they stay. The server stores it so it survives the server sleeping. */
export const MOVE_REST = 1;
export const MAX_MOVE_PAYLOAD = 96;

export function encodeMoveUp(payload: Uint8Array, rest: boolean): Uint8Array {
    const out = new Uint8Array(2 + payload.length);
    out[0] = FRAME_MOVE; out[1] = rest ? MOVE_REST : 0; out.set(payload, 2);
    return out;
}

/** null when the frame isn't a valid movement frame */
export function decodeMoveUp(buf: Uint8Array): { rest: boolean; payload: Uint8Array } | null {
    if (buf.length < 3 || buf.length > 2 + MAX_MOVE_PAYLOAD || buf[0] !== FRAME_MOVE) return null;
    return { rest: (buf[1]! & MOVE_REST) !== 0, payload: buf.subarray(2) };
}

export function encodeMoveDown(entries: Iterable<{ n: number; payload: Uint8Array }>): Uint8Array {
    let size = 1;
    const list = [...entries];
    for (const e of list) size += 3 + e.payload.length;
    const out = new Uint8Array(size);
    out[0] = FRAME_MOVE;
    let o = 1;
    for (const e of list) {
        out[o] = e.n & 255; out[o + 1] = (e.n >> 8) & 255; out[o + 2] = e.payload.length;
        out.set(e.payload, o + 3); o += 3 + e.payload.length;
    }
    return out;
}

export function decodeMoveDown(buf: Uint8Array): { n: number; payload: Uint8Array }[] {
    const out: { n: number; payload: Uint8Array }[] = [];
    if (buf[0] !== FRAME_MOVE) return out;
    let o = 1;
    while (o + 3 <= buf.length) {
        const n = buf[o]! | (buf[o + 1]! << 8), len = buf[o + 2]!;
        if (o + 3 + len > buf.length) break;
        out.push({ n, payload: buf.subarray(o + 3, o + 3 + len) });
        o += 3 + len;
    }
    return out;
}
