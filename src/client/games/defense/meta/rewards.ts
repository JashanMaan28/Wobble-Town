// What a match pays, worked out once at its end from the match report, and applied to the save:
// gems, gold, XP, crystals and materials; first clears, feats, quests, mastery and Infinite goals.

import type { School } from '../core/defs';
import type { MatchReport } from '../core/state';
import { CATALOG, actOf, worldOf } from '../content/index';
import { FEAT_GEMS, featOf } from '../content/feats';
import { MODIFIERS } from '../content/modifiers';
import type { QuestDef, QuestKind } from '../content/quests';
import { MAX_BONUS } from '../core/rules';
import { HARD, NORMAL } from './progress';
import { dailyQuests, dayKey, hotUnits, weekKey, weeklyQuests } from './rotation';
import type { QuestState, Save } from './save';
import { addXp, payMastery } from './units';

export const FIRST_CLEAR = { normal: 60, hard: 90 };
export const GOLD = { wave: 12, win: 150 };
export const XP = { wave: 6, win: 60 };
export const HARD_MULT = 1.5;
export const PARTY_BONUS = 0.1;
export const HOT_XP = 0.5, HOT_GEMS = 0.2;
export const SCHOLAR_XP = 0.5;
export const INFINITE = { from: 5, perWave: 3, cap: 300, goals: [[10, 30], [25, 60], [50, 100]] as const };
export const CHALLENGE = { gems: 40, crystals: 2, mats: 3 };
export const ACT6_MATS = { normal: 2, hard: 4 };
export const HARD6_CRYSTALS = { first: 3, each: 1 };

export interface MatchSummary {
    mode: 'story' | 'infinite' | 'challenge';
    world: string;
    act: string | null;
    hard: boolean;
    /** modifier ids chosen as Heat curses */
    curses: string[];
    /** the challenge's "rotation:slot" key */
    challenge: string | null;
    report: MatchReport;
    me: string;
    /** waves cleared (for Infinite, the waves survived) */
    waves: number;
    players: number;
    /** unit ids on my team */
    team: string[];
    now: number;
}

export interface Rewards {
    gems: number;
    gold: number;
    crystals: number;
    mats: Record<string, number>;
    xp: number;
    firstClear: boolean;
    feats: string[];
    quests: string[];
    lines: string[];
}

/** add to quest progress for this period, and finish quests that reach their goal (paying gems) */
function questStep(st: QuestState, key: number, list: QuestDef[], add: Partial<Record<QuestKind, number>>, done: string[]): number {
    if (st.key !== key) { st.key = key; st.prog = {}; st.done = []; }
    let gems = 0;
    for (const q of list) {
        if (st.done.includes(q.id)) continue;
        st.prog[q.id] = (st.prog[q.id] ?? 0) + (add[q.kind] ?? 0);
        if (st.prog[q.id]! >= q.goal) { st.done.push(q.id); gems += q.gems; done.push(q.text); }
    }
    return gems;
}

export function applyMatch(s: Save, m: MatchSummary): Rewards {
    const r: Rewards = { gems: 0, gold: 0, crystals: 0, mats: {}, xp: 0, firstClear: false, feats: [], quests: [], lines: [] };
    const won = m.report.won;
    const world = worldOf(m.world);
    const heat = Math.min(MAX_BONUS, m.curses.reduce((a, c) => a + (MODIFIERS[c]?.bonus ?? 0), 0));
    const hard = m.hard ? HARD_MULT : 1;
    const party = m.players > 1 ? PARTY_BONUS : 0;
    const hot = hotUnits(m.now);
    const anyHot = m.team.some((u) => hot.includes(u));

    // gold and XP: for every match, more for a win
    r.gold = Math.round((m.waves * GOLD.wave + (won ? GOLD.win : 0)) * hard * (1 + heat + party));
    r.xp = Math.round((m.waves * XP.wave + (won ? XP.win : 0)) * hard * (1 + heat + party));
    s.gold += r.gold;
    const takedowns = m.report.players[m.me]?.takedowns ?? {};
    for (const id of m.team) {
        const u = s.units[id];
        if (!u) continue;
        const mult = (hot.includes(id) ? 1 + HOT_XP : 1) * (u.tr === 'scholar' ? 1 + SCHOLAR_XP : 1);
        addXp(u, r.xp * mult);
        u.td += Math.round((takedowns[id] ?? 0) * mult);
    }
    let gems = 0;
    const act = m.act ? actOf(m.act) : undefined;

    if (m.mode === 'story' && act && won) {
        const bit = m.hard ? HARD : NORMAL;
        const before = s.clears[act.act.id] ?? 0;
        if (!(before & bit)) { r.firstClear = true; gems += m.hard ? FIRST_CLEAR.hard : FIRST_CLEAR.normal; r.lines.push('First clear!'); }
        s.clears[act.act.id] = before | bit;
        if (m.curses.length > (s.heat[act.act.id] ?? 0)) s.heat[act.act.id] = m.curses.length;
        // feats
        act.act.feats.forEach((spec, i) => {
            const have = s.feats[act.act.id] ?? 0;
            if (have & (1 << i)) return;
            const f = featOf(spec);
            if (f.check({ report: m.report, me: m.me, heat: m.curses.length, catalog: CATALOG })) {
                s.feats[act.act.id] = have | (1 << i);
                gems += FEAT_GEMS; r.feats.push(f.name);
            }
        });
        // the last act drops the world's material; Hard's last act drops crystals
        if (act.index === act.world.acts.length - 1) {
            const n = m.hard ? ACT6_MATS.hard : ACT6_MATS.normal;
            r.mats[act.world.material.id] = n;
            if (m.hard) r.crystals += HARD6_CRYSTALS.each + (r.firstClear ? HARD6_CRYSTALS.first : 0);
        }
    }

    if (m.mode === 'challenge' && won && m.challenge && m.challenge.length <= 24 && world && !s.chal.includes(m.challenge)) {
        s.chal = [...s.chal, m.challenge].slice(-12);
        gems += Math.round(CHALLENGE.gems * (anyHot ? 1 + HOT_GEMS : 1));
        r.crystals += CHALLENGE.crystals;
        r.mats[world.material.id] = (r.mats[world.material.id] ?? 0) + CHALLENGE.mats;
        r.lines.push('Challenge cleared');
    }

    if (m.mode === 'infinite' && world) {
        const wave = m.waves;
        if (wave > (s.inf[world.id] ?? 0)) { s.inf[world.id] = wave; r.lines.push(`Best wave in ${world.name}: ${wave}`); }
        gems += Math.round(Math.min(INFINITE.cap, Math.max(0, wave - INFINITE.from) * INFINITE.perWave) * (anyHot ? 1 + HOT_GEMS : 1));
        const day = dayKey(m.now);
        if (s.infDay.key !== day) s.infDay = { key: day, got: {} };
        INFINITE.goals.forEach(([at, g], i) => {
            const got = s.infDay.got[world.id] ?? 0;
            if (wave >= at && !(got & (1 << i))) { s.infDay.got[world.id] = got | (1 << i); gems += g; r.lines.push(`Daily goal: wave ${at}`); }
        });
    }

    // quests
    const schools = new Set<School>();
    for (const id of m.report.players[m.me]?.units ?? []) { const d = CATALOG.unit(id); if (d && d.school !== 'none') schools.add(d.school); }
    const add: Partial<Record<QuestKind, number>> = {
        kills: m.report.kills, waves: m.waves, coopWaves: m.players > 1 ? m.waves : 0,
        burns: m.report.effects.burn ?? 0, freezes: m.report.effects.freeze ?? 0, stuns: m.report.effects.stun ?? 0,
        schoolWin: won && schools.size === 1 ? 1 : 0, feat: r.feats.length, challenge: m.mode === 'challenge' && won ? 1 : 0,
        wins: won ? 1 : 0, bossKills: m.report.bossKills,
    };
    gems += questStep(s.daily, dayKey(m.now), dailyQuests(m.now), add, r.quests);
    gems += questStep(s.weekly, weekKey(m.now), weeklyQuests(m.now), add, r.quests);

    s.gems += gems;
    // mastery pays into the save itself
    r.gems = gems + payMastery(s);
    s.crystals += r.crystals;
    for (const [k, n] of Object.entries(r.mats)) s.mats[k] = (s.mats[k] ?? 0) + n;
    s.played++;
    return r;
}
