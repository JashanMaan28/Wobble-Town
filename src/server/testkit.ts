/// <reference types="@cloudflare/vitest-pool-workers/types" />
// Helpers for the server tests: WebSocket clients talking to a World, and calls to the accounts API.

import { env, exports } from 'cloudflare:workers';
import { PROTO, type C2S, type DeviceTier, type S2C } from '../shared/protocol';
import { encodeMoveUp } from '../shared/frames';
import type { Api, ApiName, ApiResult } from '../shared/api';
import { nameDecide } from './names';
import { nameIsBad } from '../shared/filter';

type Of<T extends S2C['t']> = Extract<S2C, { t: T }>;

let worldN = 0;
/** a World of its own for one test, so tests don't see each other */
export const freshWorld = (): string => `test-${Date.now().toString(36)}-${++worldN}`;
export const worldStub = (name: string): DurableObjectStub<import('./world').World> => env.WORLD.get(env.WORLD.idFromName(name));

let ipN = 0;
export const freshIp = (): string => `10.${(++ipN >> 8) & 255}.${ipN & 255}.${Math.floor(Math.random() * 250)}`;

export const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export class Client {
    msgs: S2C[] = [];
    bins: Uint8Array[] = [];
    closed: { code: number; reason: string } | null = null;
    id = '';
    n = 0;
    private wake: (() => void) | null = null;
    private binChain: Promise<void> = Promise.resolve();

    constructor(public ws: WebSocket) {
        ws.addEventListener('message', ev => {
            if (typeof ev.data === 'string') { if (ev.data !== 'pong') this.msgs.push(JSON.parse(ev.data) as S2C); }
            else {
                // binary frames arrive as a Blob on this side of the socket: read them in order
                const d: unknown = ev.data;
                this.binChain = this.binChain.then(async () => {
                    this.bins.push(new Uint8Array(d instanceof Blob ? await d.arrayBuffer() : d as ArrayBuffer));
                    this.wake?.();
                });
            }
            this.wake?.();
        });
        ws.addEventListener('close', ev => { this.closed = { code: ev.code, reason: ev.reason }; this.wake?.(); });
    }

    static async open(world: string, ip = freshIp(), headers: Record<string, string> = {}): Promise<Client> {
        const res = await worldStub(world).fetch('http://world/ws', { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip, ...headers } });
        if (!res.webSocket) throw new Error('no websocket: ' + res.status);
        res.webSocket.accept();
        return new Client(res.webSocket);
    }
    /** open and say hello; resolves with the welcome */
    static async join(world: string, hello: Partial<Extract<C2S, { t: 'hello' }>> = {}, ip?: string, headers?: Record<string, string>): Promise<[Client, Of<'welcome'>]> {
        const c = await Client.open(world, ip, headers);
        c.send({ t: 'hello', v: PROTO, av: null, tier: 0, ...hello } as C2S);
        const w = await c.next('welcome');
        c.id = w.id; c.n = w.n;
        return [c, w];
    }

    send(m: C2S | Record<string, unknown>): void { this.ws.send(JSON.stringify(m)); }
    move(payload: number[], rest = false): void { this.ws.send(encodeMoveUp(new Uint8Array(payload), rest)); }
    close(): void { try { this.ws.close(1000, 'done'); } catch { /* closed */ } }

    private async waitFor<T>(find: () => T | undefined, ms: number, what: string): Promise<T> {
        const end = Date.now() + ms;
        for (;;) {
            const v = find(); if (v !== undefined) return v;
            const left = end - Date.now();
            if (left <= 0) throw new Error(`timed out waiting for ${what}; got ${JSON.stringify(this.msgs.map(m => m.t))}`);
            await new Promise<void>(r => { const t = setTimeout(r, left); this.wake = () => { clearTimeout(t); r(); }; });
            this.wake = null;
        }
    }
    /** the first message of type `t` (that passes `ok`), taken out of the queue */
    next<T extends S2C['t']>(t: T, ok: (m: Of<T>) => boolean = () => true, ms = 3000): Promise<Of<T>> {
        return this.waitFor(() => {
            const i = this.msgs.findIndex(m => m.t === t && ok(m as Of<T>));
            if (i < 0) return undefined;
            return this.msgs.splice(i, 1)[0] as Of<T>;
        }, ms, t);
    }
    /** the next binary frame */
    nextBin(ms = 3000): Promise<Uint8Array> { return this.waitFor(() => this.bins.shift(), ms, 'a binary frame'); }
    /** wait a little and check nothing of type `t` arrived */
    async none(t: S2C['t'], ms = 250): Promise<void> {
        await sleep(ms);
        const m = this.msgs.find(x => x.t === t);
        if (m) throw new Error(`did not expect ${t}: ${JSON.stringify(m)}`);
    }
    waitClosed(ms = 3000): Promise<{ code: number; reason: string }> { return this.waitFor(() => this.closed ?? undefined, ms, 'close'); }
    clear(): void { this.msgs = []; this.bins = []; }
}

/** POST /api/<name> through the real Worker */
export async function api<N extends ApiName>(name: N, body: Api[N]['req'], ip = freshIp()): Promise<ApiResult<Api[N]['res']>> {
    // sign-ups agree to the community rules unless a test says otherwise
    const send = name === 'signup' ? { agree: true, ...body } : body;
    const r = await exports.default.fetch(new Request('http://wt/api/' + name, { method: 'POST', body: JSON.stringify(send), headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip } }));
    return r.json();
}

let userN = 0;
/** a username no test has used (random letters can spell something the name filter blocks: those are skipped) */
export function freshUser(base = 'u'): string {
    for (;;) { const u = `${base}${Date.now().toString(36).slice(-5)}${++userN}`.slice(0, 16); if (!nameIsBad(u)) return u; }
}

/** a new account whose username an admin already approved (pass review = true to leave it waiting); returns its token */
export async function account(u = freshUser(), review = false): Promise<{ u: string; tok: string }> {
    const r = await api('signup', { u, p: 'secret123' });
    if (!r.ok) throw new Error(r.e);
    if (!review) await approveName(u);
    return { u, tok: r.tok };
}

/** what an admin does in the Names tab, straight on D1 */
export async function approveName(u: string): Promise<void> {
    const r = await nameDecide(env.DB, u, true);
    if ('e' in r) throw new Error(r.e);
}

/** the World saw `u` playing game `g` for `secs` seconds: their stat budgets grow by that (statcaps.ts) */
export async function played(u: string, g: import('../shared/games').GameId, secs: number): Promise<void> {
    const { ensureSchema } = await import('./accounts');
    const { creditPlay } = await import('./statcaps');
    await ensureSchema(env.DB);
    await creditPlay(env.DB, u.toLowerCase(), g, secs);
}
