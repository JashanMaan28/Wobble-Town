// Bots (the sim runs them). Bots walk in "lanes": straight lines three blocks to the side of the line through
// the middle and a team's island, so their bridges never cross anyone's bed defence. Every map keeps its lanes
// clear and puts its islands on them (map.ts); how far out an island is and how big comes from its layout. To get anywhere they go
// out along their own lane to the middle island, cross it, and go out along the target's lane, placing blocks
// wherever the floor is missing. The decisions that only look at the map (where am I, which cells guard the
// bed, what to buy next) are plain functions, tested on their own.

import { BLOCKS, DIFF, PH, SWING_CD, Y0 } from './constants';
import { cellOf, idx, type Grid } from './grid';
import { MID, type P2, type TeamLayout } from './map';
import { ray } from './physics';
import type { Inv, Item, Ups, Wallet } from './rules';
import type { BedsGame, Ctl, Ent, Team } from './game';

export const LANE = 3, MC = MID + 0.5;

export interface PathPt extends P2 { via?: number; lane?: number }
export interface Brain {
    mode: 'collect' | 'rush' | 'build' | 'fight' | 'idle';
    plan: string;
    role: 'solo' | 'defender' | 'rusher';
    think: number; path: PathPt[]; pi: number; target: number; foe: Ent | null; hunt: boolean;
    hitT: number; jumpT: number; strafe: number; strafeT: number; err: number; errP: number;
    stuckT: number; lastX: number; lastZ: number; buyT: number; builtT: number; rushAt: number; collectTo: number;
    hurtBy: number; wander: number; wanderA: number; chaseT: number; ignoreI: number; ignoreT: number; joinAt: number;
}
export const newBrain = (): Brain => ({
    mode: 'collect', plan: '', role: 'solo', think: 0, path: [], pi: 0, target: -1, foe: null, hunt: false, hitT: 0, jumpT: 0, strafe: 1, strafeT: 0, err: 0, errP: 0,
    stuckT: 0, lastX: 0, lastZ: 0, buyT: 0, builtT: 0, rushAt: 0, collectTo: 0, hurtBy: -1, wander: 0, wanderA: 0, chaseT: 0, ignoreI: -1, ignoreT: 0, joinAt: 0,
});

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const angLerp = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

// ---------- where things are (pure) ----------
export function lanePt(T: TeamLayout, s: number): PathPt { return { x: MC + T.dir.x * s + T.lat.x * LANE, z: MC + T.dir.z * s + T.lat.z * LANE }; }

export type Where = { k: 'island'; t: number } | { k: 'mid' } | { k: 'lane'; t: number } | { k: 'other' };
/** where something is on the map: on an island, on the middle, on a lane between, or somewhere else */
export function whereIs(teams: readonly TeamLayout[], p: P2): Where {
    for (const T of teams) { const rx = p.x - T.center.x, rz = p.z - T.center.z, a = rx * T.dir.x + rz * T.dir.z, l = rx * T.lat.x + rz * T.lat.z; if (Math.abs(a) <= T.hu + 0.8 && Math.abs(l) <= T.hv + 0.8) return { k: 'island', t: T.t }; }
    const mid = teams[0]?.mid ?? { x: 8, z: 8 };
    if (Math.abs(p.x - MC) <= mid.x + 0.8 && Math.abs(p.z - MC) <= mid.z + 0.8) return { k: 'mid' };
    for (const T of teams) {
        const rx = p.x - MC, rz = p.z - MC, s = rx * T.dir.x + rz * T.dir.z, l = rx * T.lat.x + rz * T.lat.z, m = T.dir.x ? T.mid.x : T.mid.z;
        if (s >= m - 1 && s <= T.reach - T.hu + 1 && Math.abs(l - LANE) < 1.6) return { k: 'lane', t: T.t };
    }
    return { k: 'other' };
}

/** the lane point beside a team's bed (where a bot stands to break it or to cover it) */
export const bedSide = (T: TeamLayout): PathPt => lanePt(T, T.reach - 4.5);
/** how many blocks a bot wants before setting out to rush (enough to cross one gap) */
export const rushBlocks = (T: TeamLayout): number => Math.min(60, T.gap + 5);

/** a point on team t's island: a = how far out from the island's centre (away from the middle), l = to the side */
export function islePt(T: TeamLayout, a: number, l: number): PathPt { return { x: T.center.x + T.dir.x * a + T.lat.x * l, z: T.center.z + T.dir.z * a + T.lat.z * l }; }
export function isleAL(T: TeamLayout, p: P2): { a: number; l: number } { const rx = p.x - T.center.x, rz = p.z - T.center.z; return { a: rx * T.dir.x + rz * T.dir.z, l: rx * T.lat.x + rz * T.lat.z }; }

/** on your own island, keep clear of your bed: step out sideways behind it, then over to the lane side */
function ownExit(T: TeamLayout, p: P2, pts: PathPt[], toLane: boolean): void {
    const { a, l } = isleAL(T, p), side = l >= 0 ? 1 : -1;
    if (a < 1.5) { if (Math.abs(l) < 2.5) pts.push(islePt(T, Math.max(a, -6.5), side * 3)); pts.push(islePt(T, 1.5, side * 3)); }
    if (toLane && (side < 0 || a >= 1.5)) pts.push(islePt(T, 1.5, 3));
}

/** the way from p to `final` on team u's island (or the middle), along the lanes */
export function planPath(teams: readonly TeamLayout[], myTeam: number, p: P2, u: number, final: PathPt): PathPt[] {
    const w = whereIs(teams, p), pts: PathPt[] = [], U = teams[u]!;
    if (w.k === 'island' && w.t === u) { if (u === myTeam) ownExit(U, p, pts, !!final.lane); pts.push(final); }
    else {
        if (w.k === 'island') { const W = teams[w.t]!; if (w.t === myTeam) ownExit(W, p, pts, true); pts.push(lanePt(W, W.reach - 3), lanePt(W, 3)); }
        else if (w.k === 'lane') pts.push(lanePt(teams[w.t]!, 3));
        else if (w.k === 'other') pts.push({ x: MC, z: MC });
        pts.push(lanePt(U, 3));
        if (final.via) pts.push(lanePt(U, U.reach - 2));
        pts.push(final);
    }
    return pts;
}

/** the bed defence: every free cell within `layer` steps of the bed, lowest first */
export function defCells(g: Grid, T: TeamLayout, layer: number, isProtected: (i: number, j: number, k: number) => boolean): [number, number, number][] {
    const out: [number, number, number][] = [], beds = T.bed.map(cellOf);
    const [bi, , bk] = beds[0]!;
    for (let j = Y0; j <= Y0 + 2; j++) for (let k = bk - 3; k <= bk + 3; k++) for (let i = bi - 3; i <= bi + 3; i++) {
        const d = Math.min(...beds.map(([a, b, c]) => Math.abs(i - a) + Math.abs(j - b) + Math.abs(k - c)));
        if (d !== layer || g.get(i, j, k) || isProtected(i, j, k)) continue;
        out.push([i, j, k]);
    }
    out.sort((a, b) => a[1] - b[1]);
    return out;
}
export function defDist(T: TeamLayout, i: number, j: number, k: number): number { let d = 99; for (const c of T.bed) { const [a, b, q] = cellOf(c); d = Math.min(d, Math.abs(i - a) + Math.abs(j - b) + Math.abs(k - q)); } return d; }

export const botBlocks = (inv: Inv): number => inv.wool + inv.planks + inv.brick;
export const botBlockKey = (inv: Inv): Item | null => inv.wool > 0 ? 'wool' : inv.planks > 0 ? 'planks' : inv.brick > 0 ? 'brick' : null;

/** the tool for a block */
export function toolFor(inv: Inv, id: number): Item {
    const Bd = BLOCKS[id]; if (!Bd) return 'sword';
    if (Bd.kind === 'wool') return inv.shears ? 'shears' : 'sword';
    if (Bd.kind === 'planks') return inv.axe ? 'axe' : 'sword';
    if (Bd.kind === 'brick' || Bd.kind === 'obsidian') return inv.pick ? 'pick' : 'sword';
    return 'sword';
}

export type ShopPick = { up: keyof Ups } | { item: string } | null;
/** what a bot buys next, most useful things first (null = nothing) */
export function shopPick(role: Brain['role'], inv: Inv, res: Wallet, armor: number, ups: Ups): ShopPick {
    const want = role === 'defender' ? 40 : 64;
    if (res.dia >= 4 && !ups.sharp) return { up: 'sharp' };
    if (res.dia >= 2 && ups.prot < 2) return { up: 'prot' };
    if (res.dia >= 2 && ups.forge < 2) return { up: 'forge' };
    if (res.em >= 6 && armor < 3) return { item: 'armor3' };
    if (res.em >= 4 && inv.sword < 3) return { item: 'sword3' };
    if (inv.wool < 16 && res.iron >= 4) return { item: 'wool' };
    if (inv.sword < 1 && res.iron >= 10) return { item: 'sword1' };
    if (inv.wool < want && res.iron >= 4) return { item: 'wool' };
    if (inv.sword < 2 && res.gold >= 7) return { item: 'sword2' };
    if (armor < 1 && res.iron >= 24) return { item: 'armor1' };
    if (armor < 2 && res.gold >= 12) return { item: 'armor2' };
    if (role === 'defender' && inv.planks < 24 && res.gold >= 4) return { item: 'planks' };
    if (role === 'defender' && inv.brick < 12 && res.iron >= 30 && armor >= 1) return { item: 'brick' };
    if (role !== 'defender' && inv.axe < 1 && res.iron >= 10 && inv.wool >= 32) return { item: 'axe' };
    if (inv.pick < 1 && res.iron >= 10 && inv.wool >= 32) return { item: 'pick' };
    if (!inv.shears && res.iron >= 20 && inv.wool >= 48) return { item: 'shears' };
    if (inv.apple < 1 && res.gold >= 3 && inv.sword >= 2) return { item: 'apple' };
    if (inv.pick < 2 && res.iron >= 10 && inv.wool >= 64 && armor >= 1) return { item: 'pick' };
    return null;
}

// ---------- doing (on the game) ----------
const atHome = (G: BedsGame, e: Ent): boolean => { const T = G.teams[e.team]!, r = Math.max(T.hu, T.hv) + 2; return Math.abs(e.pos.x - T.center.x) < r && Math.abs(e.pos.z - T.center.z) < r && Math.abs(e.pos.y - Y0) < 3; };
const homeGen = (G: BedsGame, e: Ent): PathPt => ({ x: G.teams[e.team]!.gen.x, z: G.teams[e.team]!.gen.z, via: 1 });
const setPath = (G: BedsGame, e: Ent, u: number, final: PathPt): void => { e.bot!.path = planPath(G.teams, e.team, e.pos, u, final); e.bot!.pi = 0; };

function botShop(G: BedsGame, e: Ent): void {
    const Bn = e.bot!; if (Bn.buyT > 0) return; Bn.buyT = 0.4;
    const p = shopPick(Bn.role, e.inv, e.res, e.armor, G.teams[e.team]!.up);
    if (p && 'up' in p) { if (!G.buyUpgrade(e, p.up)) return; }
    else if (p && 'item' in p) { if (!G.buyItem(e, p.item)) return; }
    Bn.buyT = 1;
}

function lookAt(G: BedsGame, e: Ent, x: number, y: number, z: number, dt: number, sharp = 10): void {
    const o = G.eye(e), dx = x - o.x, dy = y - o.y, dz = z - o.z;
    const yaw = Math.atan2(dx, dz) + e.bot!.err, pitch = Math.atan2(dy, Math.hypot(dx, dz)) + e.bot!.errP;
    e.yaw = angLerp(e.yaw, yaw, Math.min(1, dt * sharp)); e.pitch = lerp(e.pitch, clamp(pitch, -1.5, 1.5), Math.min(1, dt * sharp));
}

function botMine(G: BedsGame, e: Ent, dt: number, i: number, j: number, k: number): boolean {
    const id = G.grid.get(i, j, k); if (!id) return true;
    e.held = toolFor(e.inv, id);
    lookAt(G, e, i + 0.5, j + 0.5, k + 0.5, dt, 14);
    G.mineStep(e, dt / DIFF[G.diff].mine, { i, j, k, c: idx(i, j, k), id });
    return !G.grid.get(i, j, k);
}

function findFoe(G: BedsGame, e: Ent): Ent | null {
    const D = DIFF[G.diff], T = G.teams[e.team]!, Bn = e.bot!;
    let best: Ent | null = null, bd = Bn.mode === 'build' || Bn.hunt ? 12 : 8;
    const o = G.eye(e);
    for (const t of G.ents) {
        if (!t.alive || t.gone || !G.enemy(e, t) || Math.abs(t.pos.y - e.pos.y) > 3.5 || (t.i === Bn.ignoreI && G.time < Bn.ignoreT && t.i !== Bn.hurtBy)) continue;
        const d = Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z); if (d >= bd && t.i !== Bn.hurtBy) continue;
        if (d > 16) continue;
        const dx = t.pos.x - o.x, dy = t.pos.y + 1.4 - o.y, dz = t.pos.z - o.z, l = Math.hypot(dx, dy, dz) || 1;
        const r = ray(G.grid, o, { x: dx / l, y: dy / l, z: dz / l }, d);
        if (r.hit && r.t < d - 0.5) continue;
        best = t; bd = d;
    }
    Bn.hurtBy = -1;
    // someone at our bed?
    if (!best && T.bedAlive) for (const t of G.ents) if (t.alive && !t.gone && G.enemy(e, t) && Math.hypot(t.pos.x - T.bedPos.x, t.pos.z - T.bedPos.z) < 9 && Math.hypot(e.pos.x - T.bedPos.x, e.pos.z - T.bedPos.z) < 30 && Math.random() < D.defend) return t;
    return best;
}

/** pick what to do next */
function decide(G: BedsGame, e: Ent): void {
    const Bn = e.bot!, D = DIFF[G.diff], T = G.teams[e.team]!;
    const foe = findFoe(G, e);
    if (foe) { Bn.mode = 'fight'; Bn.foe = foe; Bn.chaseT = 0; Bn.err = (Math.random() - 0.5) * D.aim; Bn.errP = (Math.random() - 0.5) * D.aim * 0.5; return; }
    // already at the target's island with their bed still up: finish the job
    const w = whereIs(G.teams, e.pos), tgt = G.teams[Bn.target];
    if (tgt && tgt.bedAlive && w.k === 'island' && w.t === Bn.target) { Bn.mode = 'rush'; Bn.plan = 'rush'; Bn.hunt = false; setPath(G, e, Bn.target, { ...bedSide(tgt), lane: 1 }); return; }
    const home = atHome(G, e), blocks = botBlocks(e.inv);
    // our bed needs a cover?
    if (T.bedAlive && (Bn.role === 'defender' || Bn.role === 'solo') && home && blocks >= 6 && G.time - Bn.builtT > 20) {
        const prot = (i: number, j: number, k: number) => G.protectedCell(i, j, k);
        const need = defCells(G.grid, T, 1, prot).length + (Bn.role === 'defender' ? defCells(G.grid, T, 2, prot).length : 0);
        if (need > 0) { Bn.mode = 'build'; Bn.plan = 'build'; setPath(G, e, e.team, { ...bedSide(T), lane: 1 }); return; }
    }
    const targets = G.teams.filter((U) => U.t !== e.team && !U.elim);
    const bedT = targets.filter((U) => U.bedAlive);
    if (!Bn.joinAt) Bn.joinAt = 360 + Math.random() * 120;
    const rushing = Bn.role !== 'defender' || !T.bedAlive || G.time > Bn.joinAt;
    if (rushing && G.time >= Bn.rushAt && blocks >= (Bn.plan === 'rush' ? 4 : rushBlocks(T)) && targets.length) {
        // nearest enemy island with a bed (or anyone left once the beds are gone)
        const pool = bedT.length ? bedT : targets;
        const near = pool.slice().sort((a, b) => Math.hypot(a.center.x - e.pos.x, a.center.z - e.pos.z) - Math.hypot(b.center.x - e.pos.x, b.center.z - e.pos.z));
        const U: Team = Bn.target >= 0 && pool.some((p) => p.t === Bn.target) && Math.random() < 0.85 ? G.teams[Bn.target]! : near[Math.random() < 0.7 ? 0 : Math.floor(Math.random() * near.length)]!;
        Bn.target = U.t; Bn.mode = 'rush'; Bn.plan = 'rush'; Bn.hunt = !U.bedAlive;
        setPath(G, e, U.t, U.bedAlive ? { ...bedSide(U), lane: 1 } : { ...islePt(U, 3, 0), lane: 1 });
        return;
    }
    // otherwise: home to the generator
    Bn.mode = 'collect'; Bn.plan = 'collect'; Bn.collectTo = G.time + 6 + Math.random() * 10;
    setPath(G, e, e.team, homeGen(G, e));
}

/** walk the path; place blocks where the floor's missing, mine whatever's in the way */
function walk(G: BedsGame, e: Ent, dt: number, ctl: Ctl): boolean {
    const Bn = e.bot!, P = Bn.path[Bn.pi], g = G.grid;
    if (!P) return true;
    const dx = P.x - e.pos.x, dz = P.z - e.pos.z, dist = Math.hypot(dx, dz);
    if (dist < 0.35) { Bn.pi++; return Bn.pi >= Bn.path.length; }
    const prev = Bn.pi > 0 ? Bn.path[Bn.pi - 1]! : { x: e.pos.x, z: e.pos.z };
    let ax = 0, az = 0, wx = dx / dist, wz = dz / dist;
    // a straight leg along x or z (the lanes): stay right on the line
    const zLeg = Math.abs(prev.x - P.x) < 0.01 || (Bn.pi === 0 && Math.abs(dx) < 1.2 && Math.abs(dz) > 2);
    const xLeg = Math.abs(prev.z - P.z) < 0.01 || (Bn.pi === 0 && Math.abs(dz) < 1.2 && Math.abs(dx) > 2);
    if (zLeg && Math.abs(e.pos.x - P.x) < 1.2) { az = Math.sign(dz) || 1; wx = clamp((P.x - e.pos.x) * 4, -1, 1); wz = az; }
    else if (xLeg && Math.abs(e.pos.z - P.z) < 1.2) { ax = Math.sign(dx) || 1; wz = clamp((P.z - e.pos.z) * 4, -1, 1); wx = ax; }
    const wl = Math.hypot(wx, wz) || 1; wx /= wl; wz /= wl;
    const fj = Math.ceil(e.pos.y - 0.6) - 1, bj0 = Math.floor(e.pos.y + 0.01), bj1 = Math.floor(e.pos.y + PH - 0.01);
    const ci = Math.floor(e.pos.x), ck = Math.floor(e.pos.z);
    const T0 = G.teams[e.team]!, inDef = T0.bedAlive && defDist(T0, ci, bj0, ck) <= 2;
    // the cell ahead (along the lane, or the way we're walking)
    const sx = ax || (Math.abs(wx) > 0.7 ? Math.sign(wx) : 0), sz = az || (Math.abs(wz) > 0.7 ? Math.sign(wz) : 0);
    const ni = ci + sx, nk = ck + sz;
    // something in the way at body height?
    if (sx || sz) {
        for (let jj = bj0; jj <= bj1; jj++) {
            const id = g.get(ni, jj, nk), Bd = BLOCKS[id];
            if (!id || !Bd || Bd.h < 1) continue;
            const edgeD = sx ? (sx > 0 ? ci + 1 - e.pos.x : e.pos.x - ci) : (sz > 0 ? ck + 1 - e.pos.z : e.pos.z - ck);
            const ownDef = Bd.kind !== 'map' && T0.bedAlive && !inDef && defDist(T0, ni, jj, nk) <= 2;
            if (Bd.kind === 'map' || Bd.kind === 'bed' || ownDef) { if (jj === bj0 && !g.get(ni, jj + 1, nk) && !g.get(ni, jj + 2, nk) && e.grounded && edgeD < 0.6) ctl.jump = true; break; }
            if (edgeD < 0.9) { botMine(G, e, dt, ni, jj, nk); ctl.wx = 0; ctl.wz = 0; return false; }
        }
    }
    // the floor ahead missing: bridge
    let bridging = false;
    if ((sx || sz) && e.grounded && fj <= Y0 - 1 && !g.solidH(ni, fj, nk) && (ax || az || !g.solidH(Math.floor(e.pos.x + wx * 0.7), fj, Math.floor(e.pos.z + wz * 0.7)))) {
        bridging = true;
        const key = botBlockKey(e.inv);
        if (!key) { Bn.mode = 'collect'; setPath(G, e, e.team, homeGen(G, e)); ctl.wx = ctl.wz = 0; return false; }
        e.held = key;
        e.pitch = lerp(e.pitch, -1.1, Math.min(1, dt * 8)); e.yaw = angLerp(e.yaw, Math.atan2(sx, sz), Math.min(1, dt * 8));
        const edgeD = sx ? (sx > 0 ? ci + 1 - e.pos.x : e.pos.x - ci) : (sz > 0 ? ck + 1 - e.pos.z : e.pos.z - ck);
        if (edgeD < 0.55 && e.placeCD <= 0 && G.canPlace(ni, fj, nk)) { G.place(e, ni, fj, nk, key); e.placeCD = DIFF[G.diff].place * (0.8 + Math.random() * 0.4); }
    }
    ctl.wx = wx; ctl.wz = wz;
    ctl.sneak = bridging;
    // never walk off an edge by accident
    if (!bridging && e.grounded && !g.solidH(Math.floor(e.pos.x + wx * 0.75), fj, Math.floor(e.pos.z + wz * 0.75)) && !g.solidH(Math.floor(e.pos.x + wx * 0.75), fj - 1, Math.floor(e.pos.z + wz * 0.75))) ctl.sneak = true;
    ctl.sprint = !ctl.sneak;
    if (!bridging) { e.yaw = angLerp(e.yaw, Math.atan2(wx, wz), Math.min(1, dt * 8)); e.pitch = lerp(e.pitch, 0, Math.min(1, dt * 4)); if (e.mineC < 0) e.held = 'sword'; }
    // stuck? hop, then give up on this path
    Bn.stuckT = Math.hypot(e.pos.x - Bn.lastX, e.pos.z - Bn.lastZ) < 0.02 && !bridging ? Bn.stuckT + dt : 0; Bn.lastX = e.pos.x; Bn.lastZ = e.pos.z;
    if (Bn.stuckT > 0.6 && e.grounded && (g.solidH(ni, fj, nk) || g.solidH(ni, bj0, nk))) ctl.jump = true;
    if (Bn.stuckT > 2.5) { Bn.stuckT = 0; Bn.wander = 1 + Math.random(); Bn.wanderA = Math.random() * Math.PI * 2; Bn.think = Bn.wander; }
    return false;
}

function fight(G: BedsGame, e: Ent, dt: number, ctl: Ctl): void {
    const Bn = e.bot!, D = DIFF[G.diff], f = Bn.foe;
    if (!f || !f.alive || f.gone || Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z) > 18 || Math.abs(f.pos.y - e.pos.y) > 6) { Bn.foe = null; Bn.think = 0; return; }
    e.held = 'sword';
    lookAt(G, e, f.pos.x, f.pos.y + 1.3, f.pos.z, dt, 12);
    const dx = f.pos.x - e.pos.x, dz = f.pos.z - e.pos.z, hd = Math.hypot(dx, dz) || 1;
    // can't get to them (across the void)? leave them be for a bit
    Bn.chaseT = hd > 3.0 ? Bn.chaseT + dt : 0;
    if (Bn.chaseT > 3.5) { Bn.ignoreI = f.i; Bn.ignoreT = G.time + 5; Bn.foe = null; Bn.chaseT = 0; Bn.mode = 'idle'; Bn.think = 0; return; }
    Bn.strafeT -= dt; if (Bn.strafeT <= 0) { Bn.strafeT = 0.6 + Math.random() * 1.2; Bn.strafe = Math.random() < 0.5 ? -1 : 1; if (Math.random() < 0.5) { Bn.err = (Math.random() - 0.5) * D.aim; Bn.errP = (Math.random() - 0.5) * D.aim * 0.5; } }
    let wx = dx / hd, wz = dz / hd;
    if (hd < 2.4) { wx = -dz / hd * Bn.strafe * 0.7 + dx / hd * 0.2; wz = dx / hd * Bn.strafe * 0.7 + dz / hd * 0.2; }
    const fj = Math.ceil(e.pos.y - 0.6) - 1;
    ctl.wx = wx; ctl.wz = wz; ctl.sprint = hd > 2;
    if (e.grounded && !G.grid.solidH(Math.floor(e.pos.x + wx * 0.8), fj, Math.floor(e.pos.z + wz * 0.8))) { ctl.sneak = true; ctl.sprint = false; }
    // hard bots jump in for critical hits
    Bn.jumpT -= dt;
    if (G.diff === 'hard' && hd < 3.6 && e.grounded && Bn.jumpT <= 0 && !ctl.sneak) { ctl.jump = true; Bn.jumpT = 0.9 + Math.random() * 0.6; }
    Bn.hitT -= dt;
    if (hd <= 3.1 && Math.abs(f.pos.y - e.pos.y) < 2.4 && Bn.hitT <= 0 && e.swingCD <= 0) {
        Bn.hitT = D.cd * (0.8 + Math.random() * 0.4);
        if (Math.random() > D.aim * 1.4) G.attack(e, f); else { e.swingT = 0.25; e.swingN++; e.swingCD = SWING_CD; }
    }
}

/** break the target's bed: aim at it and dig through whatever's on top */
function goBed(G: BedsGame, e: Ent, dt: number, ctl: Ctl): void {
    const Bn = e.bot!, U = G.teams[Bn.target];
    if (!U || !U.bedAlive) { Bn.think = 0; Bn.mode = 'idle'; return; }
    const o = G.eye(e);
    const cells = U.bed.map(cellOf).sort((a, b) => Math.hypot(a[0] + 0.5 - o.x, a[2] + 0.5 - o.z) - Math.hypot(b[0] + 0.5 - o.x, b[2] + 0.5 - o.z));
    const [bi, bj, bk] = cells[0]!, tx = bi + 0.5, ty = bj + 0.3, tz = bk + 0.5;
    const ddx = tx - o.x, ddy = ty - o.y, ddz = tz - o.z, dl = Math.hypot(ddx, ddy, ddz) || 1;
    lookAt(G, e, tx, ty, tz, dt, 12);
    const r = ray(G.grid, o, { x: ddx / dl, y: ddy / dl, z: ddz / dl }, Math.min(5.2, dl + 0.5));
    if (r.hit && dl < 5.2) {
        const Bd = BLOCKS[r.id]!;
        if (Bd.kind === 'bed' && Bd.team === U.t) { e.held = 'sword'; G.mineStep(e, dt, r); return; }
        if (Bd.kind !== 'map' && Bd.kind !== 'bed') { botMine(G, e, dt, r.i, r.j, r.k); return; }
    }
    // get closer
    const wx = tx - e.pos.x, wz = tz - e.pos.z, wl = Math.hypot(wx, wz) || 1;
    if (wl > 1.2) {
        ctl.wx = wx / wl; ctl.wz = wz / wl; ctl.sneak = true;
        const ni = Math.floor(e.pos.x + ctl.wx * 0.8), nk = Math.floor(e.pos.z + ctl.wz * 0.8);
        for (let jj = Math.floor(e.pos.y + 0.01); jj <= Math.floor(e.pos.y + PH - 0.01); jj++) { const id = G.grid.get(ni, jj, nk), Bd = BLOCKS[id]; if (id && Bd && Bd.kind !== 'map' && Bd.kind !== 'bed') { botMine(G, e, dt, ni, jj, nk); ctl.wx = ctl.wz = 0; return; } }
        Bn.stuckT = Math.hypot(e.pos.x - Bn.lastX, e.pos.z - Bn.lastZ) < 0.01 ? Bn.stuckT + dt : 0; Bn.lastX = e.pos.x; Bn.lastZ = e.pos.z;
        if (Bn.stuckT > 0.5 && e.grounded && G.grid.solidH(ni, Math.ceil(e.pos.y - 0.6) - 1, nk)) ctl.jump = true;
        if (Bn.stuckT > 4) { Bn.stuckT = 0; Bn.mode = 'idle'; Bn.think = 0; }
    }
}

function build(G: BedsGame, e: Ent, dt: number, ctl: Ctl): void {
    const Bn = e.bot!, T = G.teams[e.team]!;
    if (!T.bedAlive) { Bn.think = 0; return; }
    const prot = (i: number, j: number, k: number) => G.protectedCell(i, j, k);
    let cells = defCells(G.grid, T, 1, prot), layer = 1; if (!cells.length && Bn.role === 'defender') { cells = defCells(G.grid, T, 2, prot); layer = 2; }
    const key: Item | null = layer === 2 && e.inv.brick ? 'brick' : layer === 2 && e.inv.planks ? 'planks' : botBlockKey(e.inv);
    if (!cells.length || !key) { Bn.builtT = G.time; Bn.think = 0; Bn.mode = 'idle'; return; }
    const o = G.eye(e);
    const reach = cells.filter((c) => Math.hypot(c[0] + 0.5 - o.x, c[1] + 0.5 - o.y, c[2] + 0.5 - o.z) < 5.6 && G.canPlace(c[0], c[1], c[2]));
    if (!reach.length) { const s = bedSide(T), wx = s.x - e.pos.x, wz = s.z - e.pos.z, wl = Math.hypot(wx, wz); if (wl > 0.4) { ctl.wx = wx / wl; ctl.wz = wz / wl; } else { Bn.builtT = G.time; Bn.think = 0; Bn.mode = 'idle'; } return; }
    const c = reach[0]!;
    e.held = key; lookAt(G, e, c[0] + 0.5, c[1] + 0.5, c[2] + 0.5, dt, 14);
    if (e.placeCD <= 0) { G.place(e, c[0], c[1], c[2], key); e.placeCD = DIFF[G.diff].place; }
}

/** one step of a bot: what it wants to do (movement), with its actions done along the way */
export function botStep(G: BedsGame, e: Ent, dt: number): Ctl {
    const Bn = e.bot!, ctl: Ctl = { wx: 0, wz: 0, jump: false, sneak: false, sprint: false };
    if (!e.alive) return ctl;
    Bn.buyT -= dt; Bn.think -= dt;
    if (atHome(G, e)) botShop(G, e);
    if (e.hp < 9 && e.inv.apple > 0 && e.eatT <= 0 && e.useCD <= 0) { e.held = 'apple'; G.use(e, null); return ctl; }
    if (e.eatT > 0) return ctl;
    if (Bn.think <= 0 || Bn.mode === 'idle') {
        Bn.think = DIFF[G.diff].react * (0.7 + Math.random() * 0.6) + (Bn.mode === 'fight' ? 0 : 0.6);
        const keep = (Bn.mode === 'rush' || Bn.mode === 'collect' || Bn.mode === 'build') && Bn.path.length && Bn.pi < Bn.path.length;
        const foe = findFoe(G, e);
        // right at their bed and still healthy: keep digging, let them hit you
        const U = G.teams[Bn.target], atBed = Bn.mode === 'rush' && !Bn.hunt && !!U && U.bedAlive && Math.hypot(U.bedPos.x - e.pos.x, U.bedPos.z - e.pos.z) < 5 && e.hp > 9;
        if (foe && !atBed) { if (Bn.foe !== foe) Bn.chaseT = 0; Bn.mode = 'fight'; Bn.foe = foe; }
        else if (atBed) { /* keep at it */ }
        else if (Bn.mode === 'fight' || !keep) decide(G, e);
        else if (Bn.mode === 'collect' && G.time > Bn.collectTo && Bn.pi >= Bn.path.length) decide(G, e);
    }
    if (Bn.wander > 0) {   // shake loose: a second in a random direction (without walking off anything)
        Bn.wander -= dt; ctl.wx = Math.sin(Bn.wanderA); ctl.wz = Math.cos(Bn.wanderA); ctl.sneak = true;
        const ni = Math.floor(e.pos.x + ctl.wx * 0.8), nk = Math.floor(e.pos.z + ctl.wz * 0.8);
        for (let jj = Math.floor(e.pos.y + 0.01); jj <= Math.floor(e.pos.y + PH - 0.01); jj++) { const id = G.grid.get(ni, jj, nk), Bd = BLOCKS[id]; if (id && Bd && Bd.kind !== 'map' && Bd.kind !== 'bed') { botMine(G, e, dt, ni, jj, nk); break; } }
        if (Bn.wander <= 0) { Bn.mode = 'idle'; Bn.think = 0; }
        return ctl;
    }
    switch (Bn.mode) {
        case 'fight': fight(G, e, dt, ctl); break;
        case 'rush': {
            const U = G.teams[Bn.target];
            if (!U || (Bn.hunt && U.elim)) { Bn.mode = 'idle'; Bn.think = 0; break; }
            if (Bn.hunt) { if (walk(G, e, dt, ctl)) { Bn.mode = 'idle'; Bn.think = 1 + Math.random() * 2; } break; }
            // close to their bed: stop following the path and dig
            if (Math.hypot(U.bedPos.x - e.pos.x, U.bedPos.z - e.pos.z) < 5 && Math.abs(e.pos.y - Y0) < 2) goBed(G, e, dt, ctl);
            else if (walk(G, e, dt, ctl)) goBed(G, e, dt, ctl);
            break;
        }
        case 'build': if (walk(G, e, dt, ctl)) build(G, e, dt, ctl); break;
        case 'collect': if (walk(G, e, dt, ctl)) { e.held = 'sword'; if (G.time > Bn.collectTo) Bn.think = 0; } break;
        default: break;
    }
    return ctl;
}
