// People walking past the Bluff table who aren't in the game still see it, as in the old game: the bots in their
// chairs, every hand face down, the pile, the rank plate, the cards flipped by a call, the Jelly Dials spinning and
// the jelly dropping. The sim sends a small public summary to the whole town now and then (net.townEvent, at most
// about twice a second and only when something changed; no cards except the ones a call turned face up), and this
// draws it with the same TableView the players use. Loaded after the town is up (def.ts).

import * as THREE from 'three';
import type { TownScene } from '../../town/town';
import type { Json } from '../../../shared/protocol';
import { gameStore } from '../../state/game';
import { CSX, CSZ, CS_TOP } from './consts';
import type { PubPlayer, PubState } from './rules';
import { noTut } from '../casinokit/tutorial';
import { playCardSound } from './sound';
import { CAFE } from './spot';
import { TableView } from './view';

/** what the sim tells the town (all public) */
export interface StreetView {
    g: number; ph: PubState['ph']; rk: number; rd: number; t: number; pile: number; ls: number; ln: number; w: number;
    /** [spin number, seat, k, hit, slot] while a dial spins or someone's being dunked */
    sp: [number, number, number, 0 | 1, number] | null;
    /** [call number, rank, ...the cards turned up] while a call is shown */
    rv: number[] | null;
    /** [seat, name, bot, cards, out, dial, left, user, id] */
    pl: [number, string, 0 | 1, number, 0 | 1, number, 0 | 1, string, string][];
}

export function readStreet(d: unknown): StreetView | null {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const s = d as Record<string, unknown>;
    if (typeof s.g !== 'number' || typeof s.ph !== 'string' || typeof s.rk !== 'number' || !Array.isArray(s.pl) || s.pl.length > 4) return null;
    if (!s.pl.every((q) => Array.isArray(q) && q.length === 9 && typeof q[0] === 'number' && q[0] >= 0 && q[0] < 4 && typeof q[1] === 'string')) return null;
    return s as unknown as StreetView;
}

/** the summary as a public state the TableView can draw */
export function streetToPub(s: StreetView): PubState {
    const pl: (PubPlayer | null)[] = [null, null, null, null];
    for (const q of s.pl) pl[q[0]] = { s: q[0], nm: q[1].slice(0, 24), bot: q[2] ? 1 : 0, n: Math.max(0, Math.min(5, q[3] | 0)), out: q[4] ? 1 : 0, dk: q[5] | 0, left: q[6] ? 1 : 0, user: String(q[7] ?? ''), id: String(q[8] ?? '') };
    return {
        v: 0, gid: s.g, ph: s.ph, tl: 0, rd: s.rd, rank: Math.max(0, Math.min(2, s.rk | 0)), turn: s.t, must: 0, pile: Math.max(0, Math.min(20, s.pile | 0)),
        last: s.ls >= 0 ? { s: s.ls, n: s.ln } : null, claims: [], win: s.w, lo: -1, sp: s.sp ? { s: s.sp[1], k: s.sp[2], hit: s.sp[3], slot: s.sp[4] } : null, pl, order: [],
        tut: noTut(), ck: 0,
    };
}

const STALE = 30_000;
const C = new THREE.Vector3(CSX, CS_TOP, CSZ);

export function watchFromStreet(town: TownScene): void {
    let last: { s: StreetView | null; at: number } | null = null;
    let view: TableView | null = null;
    let prev: PubState | null = null;
    let spinN = -1, revN = -1, overG = -1;
    const near = () => town.camera.position.distanceTo(C) < 230;
    const stop = () => { view?.dispose(); view = null; prev = null; };
    CAFE.street = stop;
    const frame = (dt: number) => {
        const g = gameStore.getState();
        const mine = g.phase !== 'town' && g.g === 'cards';
        const on = !!last?.s && performance.now() - last.at < STALE && !mine && town.engine?.scene === town && near();
        if (!on) { if (view) stop(); return; }
        const s = last!.s!, P = streetToPub(s);
        if (!view) {
            spinN = s.sp ? s.sp[0] : -1; revN = s.rv ? s.rv[0]! : -1; overG = s.ph === 'over' || s.ph === 'res' ? s.g : -1;   // came by in the middle: no replays
            view = new TableView(town, {
                sound: (k) => { const e = town.engine; if (e && town.camera.position.distanceTo(C) < 70) playCardSound(e.sound, k); },
                charOf: (seat) => { const q = P.pl[seat]; if (!q || q.left) return null; if (q.bot) return view?.bots[seat] ?? null; const r = town.remotes.list.get(q.id); return r && !r.ch.hidden ? r.ch : null; },
                low: () => town.engine?.quality === 'low',
                reduced: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
                onSplat: () => {},
            });
        }
        // what happened since the last summary
        if (s.sp && s.sp[0] !== spinN) { spinN = s.sp[0]; view.fadeReveal(); view.startSpin(s.sp[1], s.sp[2], s.sp[3], s.sp[4]); }
        if (s.rv && s.rv[0] !== revN) { revN = s.rv[0]!; view.startReveal(s.rv.slice(2), s.rv[1]!); }
        if (prev && prev.gid === P.gid) for (let k = 0; k < 4; k++) { const a = prev.pl[k], b = P.pl[k]; if (a && b && !a.out && b.out && !b.left) view.dropJelly(k); }
        if ((s.ph === 'over' || s.ph === 'res') && overG !== s.g) { overG = s.g; if (s.w >= 0) { view.confetti(s.w); const q = P.pl[s.w]; if (q?.bot) view.bots[s.w]?.say('I win!'); } }
        if (prev && prev.rd !== P.rd) view.fadeReveal();
        prev = P;
        view.update(dt, P, town.camera, -1);
    };
    // the town's network and engine arrive a moment after the town is built
    const hook = setInterval(() => {
        const net = town.remotes.attached, eng = town.engine;
        if (!net || !eng) return;
        clearInterval(hook);
        net.on('townEvent', (_from, d: Json) => {
            if (!d || typeof d !== 'object' || Array.isArray(d) || !('cb' in d)) return;
            const cb = (d as Record<string, Json>).cb;
            last = { s: cb ? readStreet(cb) : null, at: performance.now() };
        });
        eng.onFrame(frame);
    }, 1000);
}
