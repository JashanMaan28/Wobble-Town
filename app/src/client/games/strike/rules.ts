// Wobble Strike's rules as plain numbers and functions (no three.js, no DOM), so they can be tested: the
// hand-tuned movement and gun numbers, damage and shields, the economy, rounds and sides, the Core's timings,
// what bots buy, and who plays on which team.

import { clamp, lerp, seededRng, type Rng } from '../../engine/math';
import { randomAvatar } from '../../engine/avatar/items';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { AGENT_IDS, isAgent, isMap, isMode, MODES, type AgentId, type Diff, type MapId, type ModeId, type ModeInfo } from './info';
import { AGENTS, SHIELDS, WEAPONS, type Slot, type Weapon } from './weapons';

// ---------- moving ----------
export const RUN = 18, WALKSPD = 9.5, CROUCHSPD = 7;
/** dash speed (Surge) */
export const DASH = 70;
/** bot skill: reaction time, aim error, turn speed, how often they aim for the head, how long they spray */
export const DIFF: Record<Diff, { react: number; err: number; turn: number; head: number; spray: number }> = {
    easy: { react: 0.7, err: 0.05, turn: 5, head: 0.08, spray: 4 },
    normal: { react: 0.42, err: 0.028, turn: 8, head: 0.2, spray: 6 },
    hard: { react: 0.24, err: 0.014, turn: 12, head: 0.38, spray: 9 },
};

// ---------- the economy ----------
export const ECON = { start: 800, ot: 5000, max: 9000, kill: 200, plant: 300, win: 3000, loss: 1900, lossStep: 500 } as const;
/** a round's timings (seconds), and how close you have to be to defuse or pick up the Core */
export const TIMES = { buyEcon: 30, buyQuick: 10, live: 100, planted: 45, end: 5.5, plant: 4, defuse: 7, half: 3.5, defuseR: 5.5, defuseHostR: 9, pickR: 3.2 } as const;
/** the Core going off: radius and damage */
export const BLAST = { r: 60, dmg: 400, fall: 75 } as const;

// ---------- settings ----------
export interface StrikeCfg { mode: ModeId; first: number; size: number; dmN: number; dmMap: MapId; diff: Diff; coop: boolean }

/** anything from the lobby made into valid settings (the old defaults: Standard, first to 7, 5 v 5, Ridgepoint, normal) */
export function normCfg(c: Record<string, Json>): StrikeCfg {
    const n = (v: Json | undefined, ok: number[], d: number) => { const x = Number(v); return ok.includes(x) ? x : d; };
    return {
        mode: isMode(c.mode) ? c.mode : 'std',
        first: n(c.first, [5, 7, 13], 7), size: n(c.size, [3, 5], 5), dmN: n(c.dmN, [6, 8, 10], 8),
        dmMap: isMap(c.dmMap) ? c.dmMap : 'ridge',
        diff: c.diff === 'easy' || c.diff === 'hard' ? c.diff : 'normal',
        coop: c.coop === true || c.coop === 1 || c.coop === '1',
    };
}

export const modeOf = (cfg: StrikeCfg): ModeInfo => MODES[cfg.mode];
/** the map a match plays: Deathmatch picks one, everything else is on Ridgepoint */
export const mapOf = (cfg: StrikeCfg): MapId => cfg.mode === 'dm' ? cfg.dmMap : 'ridge';
/** rounds to win */
export const firstTo = (cfg: StrikeCfg): number => cfg.mode === 'quick' ? 4 : cfg.first;
/** the last round before sides swap */
export const halfRound = (cfg: StrikeCfg): number => firstTo(cfg) - 1;
/** fighters in the match */
export const slotsOf = (cfg: StrikeCfg): number => modeOf(cfg).teams ? cfg.size * 2 : cfg.dmN;

// ---------- damage ----------
/** a gun's damage to a body part (0 head, 1 body, 2 legs) at a distance */
export function damageFor(w: Weapon, part: number, dist: number): number {
    let d = w.dmg[part] ?? w.dmg[1];
    if (w.fall && dist > w.fall[0]) d *= w.fall[1];
    return d;
}

/** shields soak damage first */
export function absorb(hp: number, shield: number, amount: number): { hp: number; shield: number } {
    let a = amount;
    if (shield > 0) { const s = Math.min(shield, a); shield -= s; a -= s; }
    return { hp: hp - a, shield };
}

/** a knife in the back hurts a lot more */
export const knifeDamage = (back: boolean): number => back ? 150 : WEAPONS.knife!.dmg[1];

/** the Core going off: damage at a distance (none past the radius) */
export const blastDamage = (d: number): number => d < BLAST.r ? BLAST.dmg * (1 - d / BLAST.fall) : 0;

// ---------- guns ----------
export interface Shooter {
    vel: { x: number; z: number };
    grounded: boolean; crouch: boolean; stunT: number; buffT: number; lockT: number;
    tagT: number; slowT: number;
}
export interface Handling { ads: number; shots: number; spin: number; walk: boolean; useT: number }

/** how far off a shot can go right now: first shots are precise when standing still, running and jumping ruin it */
export function spreadOf(f: Shooter, w: Weapon, ws: Handling): number {
    const sp = Math.hypot(f.vel.x, f.vel.z), mv = Math.pow(clamp((sp - 5) / 13, 0, 1), 1.5), air = f.grounded ? 0 : 0.11;
    if (w.pellets) return w.spread + w.run * mv + air * 0.4;
    let s = w.scope ? (ws.ads > 0.9 ? (w.scoped ?? 0) : w.spread) : w.spread * (ws.ads > 0.5 ? 0.8 : 1);
    s += w.run * mv + air + (w.bloom || 0) * Math.min(ws.shots, w.cap || 1);
    if (f.crouch) s *= 0.85;
    if (f.stunT > 0) s += 0.07;
    return s;
}

/** how fast you move: run, walk (quiet), crouch; aiming and heavy guns slow you, getting shot slows you */
export function moveSpeed(f: Shooter, w: Weapon, ws: Handling, roundEndBot = false): number {
    if (f.lockT > 0 || ws.useT) return 0;
    let s = f.crouch ? CROUCHSPD : ws.walk ? WALKSPD : RUN;
    if (ws.ads > 0.5) s *= w.scope ? 0.6 : 0.76;
    if (w.slow) s *= w.slow;
    if (w.melee) s *= 1.08;
    if (f.tagT > 0) s *= 0.6;
    if (f.slowT > 0) s *= 0.5;
    if (f.stunT > 0) s *= 0.55;
    if (f.buffT > 0) s *= 1.15;
    if (roundEndBot) s *= 0.6;
    return s;
}

/** time between shots (the Brute spins up while you hold the trigger; Overdrive speeds everything up) */
export function fireGap(w: Weapon, spin: number, buffed: boolean): number {
    let r = w.rate;
    if (w.spin) r = lerp(w.rate, w.spin, clamp(spin / 1.2, 0, 1));
    if (buffed) r *= 1.15;
    return 1 / r;
}

export const reloadMul = (buffed: boolean): number => buffed ? 0.7 : 1;

/** recoil for one shot: v = up (pitch), h = sideways (yaw). Automatics climb, then sway in a pattern you can pull against */
export function recoilKick(w: Weapon, shots: number, ads: number, crouch: boolean, rseed: number, rnd: Rng = Math.random): { v: number; h: number } {
    const s = shots - 1, k = (w.kick || 1) * (ads > 0.5 ? 0.85 : 1) * (crouch ? 0.85 : 1);
    if (!w.auto || w.pellets) return { v: k * 0.012, h: (rnd() - 0.5) * k * 0.004 };
    return { v: k * (s < 2 ? 0.003 : s < 9 ? 0.0105 : 0.0035), h: s >= 7 ? k * 0.0075 * Math.sin(s * 0.55 + rseed) : (rnd() - 0.5) * k * 0.0016 };
}

// ---------- loadouts ----------
export interface Loadout {
    credits: number; shield: number;
    lo: { primary: string | null; secondary: string | null };
    mag: { primary: number; secondary: number };
    res: { primary: number; secondary: number };
    ab: { C: number; Q: number; E: number };
    ws: { cur: Slot; reloadT: number; switchT: number; shots: number };
}

/** hand someone a gun (full magazine); `equip` switches to it */
export function give(f: Loadout, wid: string, equip = true): void {
    const w = WEAPONS[wid]; if (!w || w.melee || w.slot === 'none' || w.slot === 'melee') return;
    f.lo[w.slot] = wid; f.mag[w.slot] = w.mag; f.res[w.slot] = w.res;
    if (equip) { f.ws.cur = w.slot; f.ws.reloadT = 0; f.ws.switchT = 0.4; f.ws.shots = 0; }
}

/** back to just the starting pistol */
export function stripGuns(f: Loadout): void {
    f.lo.primary = null; f.lo.secondary = 'pip'; f.mag.secondary = 12; f.res.secondary = 36; f.mag.primary = 0; f.res.primary = 0; f.ws.cur = 'secondary';
}

export const curWid = (f: { ws: { cur: Slot }; lo: { primary: string | null; secondary: string | null } }): string => f.ws.cur === 'melee' ? 'knife' : f.lo[f.ws.cur] || 'knife';

export const addCredits = (credits: number, n: number): number => clamp(credits + n, 0, ECON.max);

/** credits at the end of a round: winners get 3000, losers 1900 plus 500 for each round lost in a row after the first (up to 2900) */
export function roundCredits(won: boolean, lossStreak: number): number {
    return won ? ECON.win : ECON.loss + ECON.lossStep * Math.min(2, Math.max(0, lossStreak - 1));
}

// ---------- rounds and sides ----------
export type Sides = ['atk' | 'def', 'atk' | 'def'];

/** what the sim announces at the start of round n: sides (swapped after halftime), the decider round */
export function roundStart(cfg: StrikeCfg, n: number, sides: Sides, score: [number, number]): { sd: Sides; half: boolean; ot: boolean } {
    const first = firstTo(cfg), half = n === halfRound(cfg) + 1;
    const sd = (half ? sides.map((s) => s === 'atk' ? 'def' : 'atk') : sides.slice()) as Sides;
    return { sd, half, ot: score[0] === first - 1 && score[1] === first - 1 };
}

/** everyone's money and guns are reset in round 1, at halftime and for the decider */
export const resetsLoadouts = (n: number, half: boolean, ot: boolean, wasOt: boolean): boolean => n === 1 || half || (ot && !wasOt);

/** the score after a round: the winner's goes up, and the loss streaks (for the loser's bonus) */
export function roundEnd(score: [number, number], loss: [number, number], win: number): { sc: [number, number]; ls: [number, number] } {
    const sc: [number, number] = [score[0], score[1]]; sc[win]!++;
    const ls: [number, number] = [loss[0], loss[1]]; ls[win] = 0; ls[1 - win]!++;
    return { sc, ls };
}

/** how a round stands after a kill: who wins (by elimination), or null while it's still on */
export function roundByElim(phase: string, sides: Sides, atkAlive: number, defAlive: number): number | null {
    const atkT = sides[0] === 'atk' ? 0 : 1, defT = 1 - atkT;
    if (phase === 'live') { if (!atkAlive) return defT; if (!defAlive) return atkT; }
    else if (phase === 'planted') { if (!defAlive) return atkT; }
    return null;
}

/** time ran out with the Core not planted: the defenders win; it went off: the attackers win */
export const defTeam = (sides: Sides): number => sides[0] === 'def' ? 0 : 1;
export const atkTeam = (sides: Sides): number => sides[0] === 'atk' ? 0 : 1;

/** the match is won when a team reaches `first` rounds (-1 = not yet) */
export const matchWinner = (score: readonly number[], first: number): number => score[0]! >= first ? 0 : score[1]! >= first ? 1 : -1;

/** how often the planted Core beeps (faster as it gets close) */
export const coreBeepGap = (t: number): number => t > 20 ? 1 : t > 10 ? 0.5 : t > 4 ? 0.25 : 0.12;

/** a flash: how long it blinds someone looking `ang` radians away from it */
export const flashTime = (ang: number): number => ang < 1.0 ? 1.9 : ang < 1.75 ? 0.6 : 0;

// ---------- planting and defusing ----------
export interface UseState { useT: number; useAct: 'plant' | 'defuse' | null }
export type UseEvent = 'plantDone' | 'defuseDone' | 'defuseStart' | 'defuseStop' | 'half' | null;

/**
 * One step of holding F. `can` is what the fighter could be doing right now ('plant' on a site with the Core,
 * 'defuse' next to it, null otherwise). Defusing keeps its halfway point for the team that reached it.
 */
export function useStep(u: UseState, can: 'plant' | 'defuse' | null, dt: number, halfMine: boolean): UseEvent {
    if (!can) { const was = u.useAct; u.useT = 0; u.useAct = null; return was === 'defuse' ? 'defuseStop' : null; }
    let ev: UseEvent = null;
    if (u.useAct !== can) { u.useAct = can; u.useT = 0; if (can === 'defuse') { u.useT = halfMine ? TIMES.half : 0; ev = 'defuseStart'; } }
    u.useT += dt;
    if (can === 'defuse' && u.useT >= TIMES.half && !halfMine) ev = 'half';
    if (can === 'plant' && u.useT >= TIMES.plant) { u.useT = 0; u.useAct = null; return 'plantDone'; }
    if (can === 'defuse' && u.useT >= TIMES.defuse) { u.useT = 0; u.useAct = null; return 'defuseDone'; }
    return ev;
}

// ---------- what bots buy ----------
/** spend a bot's credits for this round, as the old bots did: pistol rounds, team saves, rifles, shields, abilities */
export function botBuy(f: Loadout & { agent: AgentId }, o: { econ: boolean; round: number; half: number; teamBank: number }, rnd: Rng = Math.random): void {
    if (!o.econ) return;
    const A = AGENTS[f.agent], c = () => f.credits, spend = (n: number) => { f.credits -= n; };
    const pistolRound = o.round === 1 || o.round === o.half + 1;
    const save = !pistolRound && !f.lo.primary && o.teamBank < 2500 && c() < 3900;   // the team saves together
    const buyAb = (k: 'C' | 'Q') => { const a = A.ab[k]; while (f.ab[k] < a.max && c() >= a.cost) { spend(a.cost); f.ab[k]++; } };
    if (pistolRound) {
        if (rnd() < 0.5 && c() >= 400) { spend(400); f.shield = Math.max(f.shield, 25); }
        else if (c() >= 800 && rnd() < 0.5) { spend(800); give(f, 'magnum'); }
        else if (c() >= 500) { spend(500); give(f, 'hush'); }
        buyAb('C'); buyAb('Q');
        return;
    }
    if (save) { if (c() >= 1300 && rnd() < 0.5) buyAb('C'); return; }
    if (!f.lo.primary) {
        const r = rnd();
        const want = c() >= 4700 + 1000 && r < 0.12 ? 'longshot' : c() >= 3900 ? (r < 0.5 ? 'reaper' : 'halo') : c() >= 3100 ? (r < 0.4 ? 'reaper' : r < 0.8 ? 'halo' : 'verdict')
            : c() >= 2300 ? (r < 0.5 ? 'viper' : 'verdict') : c() >= 1600 ? 'viper' : c() >= 950 ? (r < 0.5 ? 'wasp' : 'pike') : null;
        if (want && c() >= WEAPONS[want]!.cost) { spend(WEAPONS[want]!.cost); give(f, want); }
    }
    if (f.shield < 50 && c() >= SHIELDS.heavy.cost) { spend(SHIELDS.heavy.cost); f.shield = 50; }
    else if (f.shield < 25 && c() >= SHIELDS.light.cost) { spend(SHIELDS.light.cost); f.shield = 25; }
    buyAb('Q'); buyAb('C');
    if (f.lo.secondary === 'pip' && c() >= 1200) { spend(800); give(f, 'magnum', false); }
}

// ---------- teams: keep a party together ----------
/** ids -> team (0 or 1) with at most `per` per team; a party goes on one team when it fits */
export function teamSplit(ids: readonly string[], parties: Readonly<Record<string, string | null | undefined>>, per: number): Record<string, number> {
    const groups = new Map<string, string[]>();
    for (const id of ids) { const k = parties[id] || 'solo:' + id; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(id); }
    const gs = [...groups.values()].sort((a, b) => b.length - a.length), cnt = [0, 0], out: Record<string, number> = {};
    for (const g of gs) {
        let t = cnt[0]! <= cnt[1]! ? 0 : 1;
        if (g.length > 1 && cnt[t]! + g.length > per && cnt[1 - t]! + g.length <= per) t = 1 - t;
        for (const id of g) { if (cnt[t]! >= per) t = 1 - t; out[id] = t; cnt[t]!++; }
    }
    return out;
}

// ---------- who plays ----------
export const BOT_NAMES: readonly (readonly [string, string])[] = [
    ['Laser Larry', 'LaserLarry'], ['ZapZilla', 'zapzilla99'], ['Neon Ninja', 'NeonNinja_'], ['Captain Pew', 'CaptainPew'], ['Sandy', 'sandy_shoots'], ['Volt', 'VoltRunner'],
    ['Pixel Sniper', 'PxlSniper'], ['Blaze', 'blaze_ttv'], ['Dusty', 'DustyDunes'], ['Glitch', 'gl1tch'], ['Rico', 'RicoRail'], ['Kiwi', 'kiwi_kills'],
];

export function shuffle<T>(a: T[], rng: Rng): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a;
}

export const agentOf = (e: { pick?: Json }): AgentId => {
    const p = e.pick;
    const a = p && typeof p === 'object' && !Array.isArray(p) ? p.agent : undefined;
    return isAgent(a) ? a : 'jolt';
};

/**
 * Who plays: people first (split across the two teams so parties stay together, or all on one team against bots
 * with "coop"), then bots with agents nobody on their team has. Deathmatch: everyone on their own team.
 * Team 0's fighters come first in the roster. The same for everyone, since it only uses its arguments.
 */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const cfg = normCfg(a.cfg), M = modeOf(cfg), rng = seededRng(a.seed), total = slotsOf(cfg);
    const humans = a.players.slice(0, total);
    const names = shuffle(BOT_NAMES.filter(([n]) => !humans.some((h) => h.name === n)), rng);
    const bot = (team: number, used: AgentId[], n: number): RosterEntry => {
        const [name, user] = names.pop() ?? ['Bot', 'bot'];
        const pool = shuffle(AGENT_IDS.filter((x) => !used.includes(x)), rng), agent = pool[0] ?? AGENT_IDS[Math.floor(rng() * AGENT_IDS.length)]!;
        used.push(agent);
        return { id: 'bot' + n, name, bot: true, team, pick: { agent }, av: { ...randomAvatar(name, rng), user } as unknown as Json };
    };
    const human = (h: LobbyPlayer, team: number): RosterEntry => ({ id: h.id, name: h.name, bot: false, team, pick: { agent: agentOf(h) }, av: h.av as unknown as Json });
    let bn = 0;
    if (!M.teams) {
        const out = humans.map((h, i) => human(h, i)), used: AgentId[] = [];
        while (out.length < total) out.push(bot(out.length, used, ++bn));
        return out;
    }
    const per = cfg.size, parties: Record<string, string | null> = {};
    for (const h of humans) parties[h.id] = h.party;
    const split = cfg.coop ? Object.fromEntries(humans.map((h, i) => [h.id, i < per ? 0 : 1])) : teamSplit(humans.map((h) => h.id), parties, per);
    const teams: RosterEntry[][] = [[], []];
    for (const h of humans) teams[split[h.id] ?? 0]!.push(human(h, split[h.id] ?? 0));
    for (const t of [0, 1]) {
        const used = teams[t]!.map((e) => agentOf(e));
        while (teams[t]!.length < per) teams[t]!.push(bot(t, used, ++bn));
    }
    return [...teams[0]!, ...teams[1]!];
}
