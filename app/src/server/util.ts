// Small helpers shared by the Worker, the World and accounts.

import type { Json } from '../shared/protocol';

/** a string from untrusted input: control characters removed, trimmed, cut to `max` */
export const str = (v: unknown, max: number): string =>
    (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/** the JSON length of a value, or Infinity when it can't be turned into JSON */
export function jsonLen(v: unknown): number {
    try { const s = JSON.stringify(v); return s === undefined ? Infinity : s.length; } catch { return Infinity; }
}

/** a plain object (not null, not an array) */
export const isObj = (v: unknown): v is { [k: string]: Json } => !!v && typeof v === 'object' && !Array.isArray(v);

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

export const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

export const hex = (buf: ArrayBuffer | Uint8Array): string => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const randHex = (bytes: number): string => hex(crypto.getRandomValues(new Uint8Array(bytes)));

/** the caller's address (bans, rate limits) */
export const ipOf = (req: Request): string => req.headers.get('CF-Connecting-IP') || 'local';
