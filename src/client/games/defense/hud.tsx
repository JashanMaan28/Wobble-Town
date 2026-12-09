// The Wobble Defense HUD. In the hub: currencies, the Play / Summon / Units / Quests panels and the summon
// reveal. In a match: the wave and the gate, the boss bar, the hotbar of my team, the card of the unit I
// picked, banners and the results. It only reads the store and calls defenseActions; match.ts does the rest.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { TARGET_MODES, RARITY_ORDER, type Rarity, type UnitDef } from './core/defs';
import { levelsOf, maxLevel } from './core/stats';
import { ENEMIES, UNITS, WORLDS, actOf, unitsOf, worldOf } from './content/index';
import { featOf } from './content/feats';
import { MASTERY } from './content/mastery';
import { CURSES, MAX_CURSES, MODIFIERS } from './content/modifiers';
import { REROLL_COST, TRAIT_BY_ID } from './content/traits';
import { HARD, NORMAL, actOpen, challengesOpen, heatOpen, infiniteOpen } from './meta/progress';
import { BANNER_EVERY, CHALLENGE_EVERY, DAY, challengeKey, challenges, dailyQuests, dayKey, featured, hotUnits, nextChange, weekKey, weeklyQuests } from './meta/rotation';
import { TEAM_SIZE, type Owned, type Save } from './meta/save';
import { PITY_LEGENDARY, PITY_MYTHIC, RATES, SUMMON_COST, TEN_COST } from './meta/summon';
import { AWAKEN_GOLD, AWAKEN_LEVEL, AWAKEN_MATS, ECHO_PRICE, awakenNeeds, goldToNext, masteryTier, xpToNext } from './meta/units';
import { defenseActions as A, defenseHud, type DefenseHud, type Panel } from './store';
import { RARITY_COL } from './view/models';
import { AUTO_PLANS, RESERVES, type AutoPlan, type ManagerRow } from './manager';
import type { Selection } from './net/protocol';
import { FREE_MAX, SPEEDS, SPEED_PASS, speedLabel } from './speed';
import { accountStore } from '../../state/account';
import './hud.css';

const use = <T,>(f: (s: DefenseHud) => T): T => useStore(defenseHud, f);
const RAR_NAME: Record<Rarity, string> = { rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythic: 'Mythic' };
const SCHOOL: Record<string, string> = { phys: 'Physical', magic: 'Magic', none: '' };
const ELEMENT: Record<string, string> = { fire: 'Fire', frost: 'Frost', storm: 'Storm', shadow: 'Shadow', light: 'Light', void: 'Void', none: '' };
const MODE_NAME: Record<string, string> = { first: 'First', last: 'Last', strongest: 'Strongest', weakest: 'Weakest', closest: 'Closest' };
const MAT_NAME: Record<string, string> = Object.fromEntries(WORLDS.map((w) => [w.material.id, w.material.name]));
const short = (n: number): string => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)));
const clock = (ms: number): string => { const m = Math.max(0, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const cssVar = (o: Record<string, string | number>): React.CSSProperties => o as React.CSSProperties;

/** a unit's face: its outfit colours, its initial and a rarity rim */
function Face({ def, size = 'md', dim }: { def: UnitDef; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
    return <span className={`defense-face defense-face--${size}` + (dim ? ' is-dim' : '')}
        style={cssVar({ '--c1': def.look.col, '--c2': def.look.col2, '--hair': def.look.hair, '--rar': RARITY_COL[def.rarity] })}>
        <i className="defense-face__hair" /><b>{def.name[0]}</b>
    </span>;
}

function Stars({ n }: { n: number }) {
    return <span className="defense-stars" aria-label={`${n} stars`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'is-on' : ''} />)}</span>;
}

function Msg() {
    const msg = use((s) => s.msg);
    const [show, setShow] = useState(false);
    useEffect(() => { if (!msg) return; setShow(true); const t = setTimeout(() => setShow(false), 3200); return () => clearTimeout(t); }, [msg]);
    if (!msg || !show) return null;
    return <div key={msg.id} className="defense-msg wk-toast">{msg.text}</div>;
}

function Banner() {
    const b = use((s) => s.banner), over = use((s) => !!s.results);
    const [show, setShow] = useState(false);
    useEffect(() => { if (!b) return; setShow(true); const t = setTimeout(() => setShow(false), 3400); return () => clearTimeout(t); }, [b]);
    if (!b || !show || over) return null;
    return <div key={b.id} className="defense-banner"><b>{b.title}</b>{b.sub && <span>{b.sub}</span>}</div>;
}

// ---------------- the hub ----------------

function Wallet() {
    const s = use((x) => x.save);
    return <div className="defense-wallet">
        <span className="wk-plate defense-cur"><Icon name="diamond" tone="sky" /><b className="wk-num">{short(s.gems)}</b><em>gems</em></span>
        <span className="wk-plate defense-cur"><Icon name="coins" tone="sun" /><b className="wk-num">{short(s.gold)}</b><em>gold</em></span>
        {s.crystals > 0 && <span className="wk-plate defense-cur"><Icon name="sparkle" tone="grape" /><b className="wk-num">{s.crystals}</b><em>crystals</em></span>}
        {s.echoes > 0 && <span className="wk-plate defense-cur"><Icon name="wave" tone="berry" /><b className="wk-num">{s.echoes}</b><em>echoes</em></span>}
    </div>;
}

function HubMenu() {
    const panel = use((s) => s.panel), sel = use((s) => s.sel), host = use((s) => s.host), others = use((s) => s.others);
    const items: [Exclude<Panel, null>, string, Parameters<typeof Icon>[0]['name']][] = [['play', 'Play', 'play'], ['summon', 'Summon', 'sparkle'], ['units', 'Units', 'people'], ['quests', 'Quests', 'flag']];
    return <div className="defense-menu">
        {items.map(([k, label, ic]) => <button key={k} type="button" className={'wk-btn wk-btn--sm ' + (panel === k ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.panel(panel === k ? null : k)}><Icon name={ic} />{label}</button>)}
        <div className="defense-next wk-plate">
            <span>{selName(sel)}</span>
            {host ? <button type="button" className="wk-btn wk-btn--leaf wk-btn--sm" onClick={() => A.start()}><Icon name="play" />Start{others.length ? ` (${others.length + 1})` : ''}</button>
                : <em>The host starts the match</em>}
        </div>
    </div>;
}

function selName(sel: Selection): string {
    const w = worldOf(sel.world);
    if (sel.mode === 'infinite') return `${w?.name ?? ''} · Infinite`;
    const a = sel.act ? actOf(sel.act) : undefined;
    const name = a ? `${a.index + 1}. ${a.act.name}` : '';
    if (sel.mode === 'challenge') return `Challenge: ${name} · ${MODIFIERS[sel.mod ?? '']?.name ?? ''}`;
    return `${name}${sel.hard ? ' · Hard' : ''}${sel.curses.length ? ` · ${sel.curses.length} Heat` : ''}`;
}

function Overlay({ children, wide, label }: { children: React.ReactNode; wide?: boolean; label: string }) {
    return <div className="defense-overlay" onClick={(e) => { if (e.target === e.currentTarget) A.panel(null); }}>
        <div className={'defense-panel wk-panel wk-pop-in' + (wide ? ' is-wide' : '')} role="dialog" aria-label={label}>{children}</div>
    </div>;
}

function Head({ title, children }: { title: string; children?: React.ReactNode }) {
    return <div className="defense-panel__head">
        <h2>{title}</h2>
        {children}
        <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => A.panel(null)}><Icon name="close" /></button>
    </div>;
}

function PlayPanel() {
    const save = use((s) => s.save), sel = use((s) => s.sel), host = use((s) => s.host), now = use((s) => s.now);
    const [mode, setMode] = useState(sel.mode);
    const [world, setWorld] = useState(sel.world);
    const W = worldOf(world) ?? WORLDS[0]!;
    const pick = (x: Partial<Selection>): void => A.select({ ...sel, curses: [], challenge: null, mod: null, ...x });
    const chal = challengesOpen(save);
    return <Overlay label="Play" wide>
        <Head title="Play">
            <div className="wk-tabs">
                {(['story', 'infinite', 'challenge'] as const).map((m) => <button key={m} type="button" className={'wk-tab' + (mode === m ? ' is-on' : '')} onClick={() => setMode(m)}>
                    {m === 'story' ? 'Story' : m === 'infinite' ? 'Infinite' : 'Challenges'}</button>)}
            </div>
        </Head>
        {!host && <p className="defense-note"><Icon name="info" />In a group the host picks. You can still look around.</p>}
        {mode !== 'challenge' && <div className="defense-worlds">
            {WORLDS.map((w) => {
                const open = actOpen(save, w.acts[0]!.id, false);
                return <button key={w.id} type="button" disabled={!open} className={'defense-world' + (world === w.id ? ' is-on' : '')}
                    style={cssVar({ '--a': w.look.accent, '--g': w.look.ground })} onClick={() => setWorld(w.id)}>
                    <b>{w.index + 1}. {w.name}</b><span>{open ? w.blurb : 'Clear the world before it'}</span>
                    {w.rule && <em>{MODIFIERS[w.rule]?.name}</em>}
                </button>;
            })}
        </div>}
        <div className="defense-scroll wk-scroll">
            {mode === 'story' && <div className="defense-acts">
                {W.acts.map((a, i) => {
                    const c = save.clears[a.id] ?? 0, open = actOpen(save, a.id, false), hardOpen = actOpen(save, a.id, true);
                    const on = sel.mode === 'story' && sel.act === a.id;
                    const feats = save.feats[a.id] ?? 0;
                    return <div key={a.id} className={'defense-act' + (on ? ' is-on' : '') + (open ? '' : ' is-locked')}>
                        <div className="defense-act__top">
                            <b>{i + 1}. {a.name}</b>
                            <span className="defense-act__marks">
                                {c & NORMAL ? <span className="wk-tag wk-tag--leaf"><Icon name="check" />Cleared</span> : null}
                                {c & HARD ? <span className="wk-tag wk-tag--red"><Icon name="skull" />Hard</span> : null}
                                {(save.heat[a.id] ?? 0) > 0 && <span className="wk-tag wk-tag--tang"><Icon name="fire" />{save.heat[a.id]}</span>}
                            </span>
                        </div>
                        <span className="defense-act__sub">{a.waves} waves{a.boss ? ` · boss: ${unitName(a.boss)}` : ''}{a.intro ? ` · new: ${unitName(a.intro)}` : ''}</span>
                        <div className="defense-feats">{a.feats.map((f, k) => { const F = featOf(f); return <span key={f} className={'defense-feat' + (feats & (1 << k) ? ' is-got' : '')} title={F.desc}><Icon name={feats & (1 << k) ? 'medal' : 'target'} />{F.name}</span>; })}</div>
                        {open ? <div className="defense-act__btns">
                            <button type="button" className={'wk-btn wk-btn--sm ' + (on && !sel.hard ? 'wk-btn--sun' : 'wk-btn--paper')} disabled={!host} onClick={() => pick({ mode: 'story', world: W.id, act: a.id, hard: false })}>Normal</button>
                            <button type="button" className={'wk-btn wk-btn--sm ' + (on && sel.hard ? 'wk-btn--berry' : 'wk-btn--paper')} disabled={!host || !hardOpen} onClick={() => pick({ mode: 'story', world: W.id, act: a.id, hard: true })}>{hardOpen ? 'Hard' : <><Icon name="lock" />Hard</>}</button>
                        </div> : <span className="defense-lock"><Icon name="lock" />Clear the act before</span>}
                    </div>;
                })}
            </div>}
            {mode === 'story' && sel.mode === 'story' && sel.act && heatOpen(save, sel.act) && host && <Heat sel={sel} />}
            {mode === 'infinite' && <div className="defense-inf">
                <p>Waves never stop: they get tougher every time, with a boss every ten. Gems for every wave past the fifth, and three goals a day per world.</p>
                <p>Best here: <b>{save.inf[W.id] ?? 0}</b> waves</p>
                {infiniteOpen(save, W.id)
                    ? <button type="button" className={'wk-btn ' + (sel.mode === 'infinite' && sel.world === W.id ? 'wk-btn--sun' : 'wk-btn--paper')} disabled={!host} onClick={() => pick({ mode: 'infinite', world: W.id, act: null, hard: false })}><Icon name="repeat" />Infinite in {W.name}</button>
                    : <span className="defense-lock"><Icon name="lock" />Clear {W.acts[W.acts.length - 1]!.name} to open</span>}
            </div>}
            {mode === 'challenge' && (chal ? <div className="defense-acts">
                <p className="defense-note"><Icon name="clock" />New challenges in {clock(nextChange(now, CHALLENGE_EVERY) - now)}. Each pays gems, Trait Crystals and its world's material once.</p>
                {challenges(now).map((c) => {
                    const key = `${challengeKey(now)}:${c.slot}`, a = actOf(c.act), m = MODIFIERS[c.mod];
                    const done = save.chal.includes(key), on = sel.mode === 'challenge' && sel.challenge === key;
                    return <div key={key} className={'defense-act' + (on ? ' is-on' : '')}>
                        <div className="defense-act__top"><b>{m?.name}</b>{done && <span className="wk-tag wk-tag--leaf"><Icon name="check" />Done</span>}</div>
                        <span className="defense-act__sub">{a?.world.name} · {a?.act.name}</span>
                        <span className="defense-act__desc">{m?.desc}</span>
                        <div className="defense-act__btns"><button type="button" className={'wk-btn wk-btn--sm ' + (on ? 'wk-btn--sun' : 'wk-btn--paper')} disabled={!host}
                            onClick={() => pick({ mode: 'challenge', world: c.world, act: c.act, hard: false, challenge: key, mod: c.mod })}>Pick</button></div>
                    </div>;
                })}
            </div> : <p className="defense-lock"><Icon name="lock" />Clear Lantern Bridge (World 1, act 3) to open challenges.</p>)}
        </div>
        <div className="defense-panel__foot">
            <span>{selName(sel)}</span>
            {host && <button type="button" className="wk-btn wk-btn--leaf" onClick={() => A.start()}><Icon name="play" />Start</button>}
        </div>
    </Overlay>;
}

const unitName = (id: string): string => UNITS.get(id)?.name ?? ENEMIES.get(id)?.name ?? id;

/** Heat: curses you choose for more reward, on acts you have cleared */
function Heat({ sel }: { sel: Selection }) {
    const toggle = (id: string): void => {
        const on = sel.curses.includes(id);
        if (!on && sel.curses.length >= MAX_CURSES) return;
        A.select({ ...sel, curses: on ? sel.curses.filter((c) => c !== id) : [...sel.curses, id] });
    };
    const bonus = sel.curses.reduce((t, c) => t + (MODIFIERS[c]?.bonus ?? 0), 0);
    return <div className="defense-heat">
        <div className="defense-heat__head"><Icon name="fire" tone="tang" /><b>Heat</b><span>Up to {MAX_CURSES} curses for more gold and XP. Now: +{Math.round(bonus * 100)}%</span></div>
        <div className="defense-heat__list">{CURSES.map((id) => {
            const m = MODIFIERS[id]!, on = sel.curses.includes(id);
            return <button key={id} type="button" className={'defense-curse' + (on ? ' is-on' : '')} onClick={() => toggle(id)} title={m.desc}>
                <b>{m.name}</b><span>{m.desc}</span><em>+{Math.round(m.bonus * 100)}%</em>
            </button>;
        })}</div>
    </div>;
}

function SummonPanel() {
    const save = use((s) => s.save), now = use((s) => s.now);
    const f = featured(now);
    const hot = hotUnits(now);
    return <Overlay label="Summon" wide>
        <Head title="Summon"><span className="defense-cur defense-cur--ink"><Icon name="diamond" tone="sky" /><b>{short(save.gems)}</b></span></Head>
        <div className="defense-scroll wk-scroll">
            <div className="defense-banner-card">
                <div className="defense-banner-card__units">
                    {(Object.entries(f) as [Rarity, string][]).sort((a, b) => RARITY_ORDER.indexOf(b[0]) - RARITY_ORDER.indexOf(a[0])).map(([r, id]) => {
                        const d = UNITS.get(id)!;
                        return <div key={id} className="defense-feat-unit"><Face def={d} size="lg" /><b>{d.name}</b><span style={{ color: RARITY_COL[r] }}>{RAR_NAME[r]} · featured</span><em>{d.role}</em></div>;
                    })}
                </div>
                <p className="defense-note"><Icon name="clock" />Featured units change in {clock(nextChange(now, BANNER_EVERY) - now)}. A featured unit is half of every pull of its rarity.</p>
                <div className="defense-summon-btns">
                    <button type="button" className={'wk-btn ' + (save.gems >= SUMMON_COST ? 'wk-btn--sky' : 'wk-btn--paper')} onClick={() => A.summon(1)}><Icon name="sparkle" />Summon ×1 · {SUMMON_COST}</button>
                    <button type="button" className={'wk-btn ' + (save.gems >= TEN_COST ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => A.summon(10)}><Icon name="sparkle" />Summon ×10 · {TEN_COST}</button>
                </div>
            </div>
            <div className="defense-odds">
                {[...RARITY_ORDER].reverse().map((r) => <span key={r} className="defense-rar" style={cssVar({ '--rar': RARITY_COL[r] })}>{RAR_NAME[r]} {RATES[r]}%</span>)}
            </div>
            <ul className="defense-pity">
                <li>Every ten-pull holds at least one Epic.</li>
                <li>A Legendary or better within {PITY_LEGENDARY} pulls: <b>{Math.max(0, PITY_LEGENDARY - save.pity.l)}</b> to go.</li>
                <li>A Mythic within {PITY_MYTHIC} pulls: <b>{Math.max(0, PITY_MYTHIC - save.pity.m)}</b> to go.</li>
                <li>A copy you already have adds a star (up to 5). After that it turns into Echoes, which buy any unit of that rarity.</li>
            </ul>
            {hot.length > 0 && <p className="defense-note"><Icon name="fire" tone="tang" />Hot today: {hot.map(unitName).join(', ')} earn +50% XP and a little extra gems.</p>}
        </div>
    </Overlay>;
}

function UnitsPanel() {
    const save = use((s) => s.save), page = use((s) => s.unitPage);
    const all = RARITY_ORDER.flatMap((r) => unitsOf(r)).reverse();
    if (page) return <UnitPage id={page} />;
    return <Overlay label="Units" wide>
        <Head title="Units"><span className="defense-note">Click a unit to train it or put it on your team</span></Head>
        <div className="defense-team">
            {Array.from({ length: TEAM_SIZE }, (_, i) => {
                const id = save.team[i], d = id ? UNITS.get(id) : null;
                return <div key={i} className="defense-slot">
                    <span className="defense-slot__n">{i + 1}</span>
                    {d ? <button type="button" className="defense-slot__btn" onClick={() => A.unitPage(d.id)}><Face def={d} /><b>{d.name}</b><span>Lv {save.units[d.id]?.lv}</span></button>
                        : <span className="defense-slot__empty">Empty</span>}
                    {d && <button type="button" className="defense-slot__x" aria-label="Take off the team" onClick={() => A.setTeam(i, null)}><Icon name="close" /></button>}
                </div>;
            })}
        </div>
        <div className="defense-scroll wk-scroll">
            <div className="defense-grid">
                {all.map((d) => {
                    const u = save.units[d.id];
                    return <button key={d.id} type="button" className={'defense-card' + (u ? '' : ' is-missing') + (save.team.includes(d.id) ? ' is-team' : '')}
                        style={cssVar({ '--rar': RARITY_COL[d.rarity] })} onClick={() => A.unitPage(d.id)}>
                        <Face def={d} dim={!u} />
                        <b>{d.name}</b>
                        <span className="defense-rar-t">{RAR_NAME[d.rarity]}</span>
                        {u ? <><span>Lv {u.lv}{u.aw ? ' · Awakened' : ''}</span><Stars n={u.st} /></> : <span>Not owned</span>}
                        {u?.tr && <i className="defense-trait-dot" style={{ background: TRAIT_BY_ID[u.tr]?.col }} title={TRAIT_BY_ID[u.tr]?.name} />}
                    </button>;
                })}
            </div>
        </div>
    </Overlay>;
}

function UnitPage({ id }: { id: string }) {
    const save = use((s) => s.save);
    const d = UNITS.get(id);
    if (!d) return null;
    const u: Owned | undefined = save.units[id];
    const lv = levelsOf(d, !!u?.aw);
    const top = maxLevel(d, !!u?.aw);
    const L0 = lv[0]!, Lt = lv[top]!;
    const tier = u ? masteryTier(u) : 0;
    const trait = u?.tr ? TRAIT_BY_ID[u.tr] : null;
    const onTeam = save.team.indexOf(id);
    const free = save.team.findIndex((x) => !x);
    const gold1 = u ? goldToNext(u) : 0;
    const needs = u ? awakenNeeds(d, u) : [];
    const mat = d.awaken?.mat;
    return <Overlay label={d.name} wide>
        <div className="defense-panel__head">
            <button type="button" className="wk-btn wk-btn--paper wk-btn--icon wk-btn--sm" aria-label="Back" onClick={() => A.unitPage(null)}><Icon name="back" /></button>
            <h2>{d.name} <small>{d.title}</small></h2>
            <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => A.panel(null)}><Icon name="close" /></button>
        </div>
        <div className="defense-scroll wk-scroll">
            <div className="defense-up">
                <Face def={d} size="lg" dim={!u} />
                <div className="defense-up__txt">
                    <span className="defense-rar" style={cssVar({ '--rar': RARITY_COL[d.rarity] })}>{RAR_NAME[d.rarity]}</span>
                    <span className="defense-tags">{[d.role, SCHOOL[d.school], ELEMENT[d.element], d.terrain === 'hill' ? 'Hill' : d.terrain === 'any' ? 'Hill or ground' : 'Ground'].filter(Boolean).map((t) => <i key={t}>{t}</i>)}</span>
                    <p>{d.blurb}</p>
                    <p className="defense-up__nums">Places for {L0.cost} · up to {d.cap} at once · {top} upgrades{Lt.damage ? ` · max ${Lt.damage} damage` : ''}{Lt.income ? ` · max +${Lt.income} a wave${d.kind === 'stash' ? ' into the tree' : ''}` : ''}</p>
                </div>
            </div>
            {!u ? <div className="defense-box">
                <p>You don't have {d.name} yet. Summon for them, or buy them with {ECHO_PRICE[d.rarity]} Echoes (you have {save.echoes}).</p>
                <button type="button" className={'wk-btn wk-btn--sm ' + (save.echoes >= ECHO_PRICE[d.rarity] ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => A.buyEcho(id)}><Icon name="wave" />Buy · {ECHO_PRICE[d.rarity]} Echoes</button>
            </div> : <>
                <div className="defense-box">
                    <div className="defense-box__row"><b>Level {u.lv}</b><Stars n={u.st} />
                        {onTeam >= 0 ? <button type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => A.setTeam(onTeam, null)}>Take off team</button>
                            : <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => A.setTeam(free >= 0 ? free : TEAM_SIZE - 1, id)}><Icon name="plus" />Add to team</button>}</div>
                    {gold1 > 0 ? <>
                        <div className="wk-bar" style={cssVar({ '--v': u.xp / xpToNext(u.lv) })} />
                        <div className="defense-box__row"><span>{u.xp} / {xpToNext(u.lv)} XP. Levels and stars add damage and range.</span>
                            <button type="button" className={'wk-btn wk-btn--sm ' + (save.gold >= gold1 ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.train(id, 1)}><Icon name="coins" />Train · {short(gold1)}</button>
                            <button type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => A.train(id, 5)}>×5</button></div>
                    </> : <span>Top level.</span>}
                </div>
                <div className="defense-box">
                    <div className="defense-box__row"><b>Trait</b>{trait ? <span className="defense-trait" style={{ background: trait.col }}>{trait.name}</span> : <span>None</span>}
                        <button type="button" className={'wk-btn wk-btn--sm ' + (save.crystals >= REROLL_COST.crystals && save.gold >= REROLL_COST.gold ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => A.reroll(id)}><Icon name="shuffle" />Reroll · {REROLL_COST.crystals} crystal + {REROLL_COST.gold} gold</button></div>
                    {trait && <span>{trait.desc}</span>}
                </div>
                <div className="defense-box">
                    <div className="defense-box__row"><b>Mastery</b><span>{u.td} takedowns</span></div>
                    {MASTERY.map((t, i) => <div key={i} className={'defense-tier' + (tier > i ? '' : ' is-locked')}>
                        <span className="defense-tier__n">{t.takedowns}</span>
                        {t.perks.map((p, k) => <button key={p.id} type="button" disabled={tier <= i} className={'defense-perk' + (u.pk[i] === k ? ' is-on' : '')} onClick={() => A.perk(id, i, k as 0 | 1)} title={p.desc}><b>{p.name}</b><span>{p.desc}</span></button>)}
                    </div>)}
                </div>
                {d.awaken && <div className="defense-box defense-awaken">
                    <div className="defense-box__row"><b><Icon name="sparkle" tone="sun" />Awakening: {d.awaken.name}</b>{u.aw && <span className="wk-tag wk-tag--sun">Awakened</span>}</div>
                    <span>{d.awaken.note}</span>
                    {!u.aw && <><span>Needs 5 stars, level {AWAKEN_LEVEL}, {AWAKEN_MATS} {mat ? MAT_NAME[mat] : ''} (you have {mat ? save.mats[mat] ?? 0 : 0}) and {short(AWAKEN_GOLD)} gold.{needs.length ? ` Still missing: ${needs.join(', ')}.` : ''}</span>
                        <button type="button" className="wk-btn wk-btn--sm wk-btn--sun" onClick={() => A.awaken(id)}>Awaken</button></>}
                </div>}
                <div className="defense-box">
                    <b>Upgrades in a match</b>
                    <ol className="defense-levels">{lv.map((l, i) => <li key={i}><span>{i === 0 ? 'Place' : `Lv ${i + 1}`} · {l.cost}</span>{l.damage ? <span>{l.damage} dmg</span> : null}{l.income ? <span>+{l.income}/wave{d.kind === 'stash' ? ' (tree)' : ''}</span> : null}{l.note ? <em>{l.note}</em> : null}</li>)}</ol>
                </div>
            </>}
        </div>
    </Overlay>;
}

function QuestsPanel() {
    const save = use((s) => s.save), now = use((s) => s.now);
    const list = (title: string, qs: ReturnType<typeof dailyQuests>, st: Save['daily'], key: number, ends: number) => {
        const cur = st.key === key;
        return <div className="defense-box">
            <div className="defense-box__row"><b>{title}</b><span>New in {clock(ends - now)}</span></div>
            {qs.map((q) => {
                const p = cur ? Math.min(q.goal, st.prog[q.id] ?? 0) : 0, done = cur && st.done.includes(q.id);
                return <div key={q.id} className={'defense-quest' + (done ? ' is-done' : '')}>
                    <Icon name={done ? 'check' : 'flag'} tone={done ? 'leaf' : 'ink'} />
                    <span>{q.text}</span>
                    <span className="defense-quest__p">{p} / {q.goal}</span>
                    <span className="defense-quest__g"><Icon name="diamond" tone="sky" />{q.gems}</span>
                </div>;
            })}
        </div>;
    };
    return <Overlay label="Quests">
        <Head title="Quests" />
        <div className="defense-scroll wk-scroll">
            {list('Today', dailyQuests(now), save.daily, dayKey(now), nextChange(now, DAY))}
            {list('This week', weeklyQuests(now), save.weekly, weekKey(now), ((weekKey(now) + 1) * 7 - 3) * DAY)}
            <p className="defense-note"><Icon name="info" />Feats on each act and Heat curses also pay gems. Look for them in Play.</p>
        </div>
    </Overlay>;
}

function Reveal() {
    const r = use((s) => s.reveal), gems = use((s) => s.save.gems);
    const [shown, setShown] = useState(0);
    useEffect(() => {
        if (!r) return;
        setShown(0);
        const t = setInterval(() => setShown((n) => { if (n >= r.pulls.length) { clearInterval(t); return n; } return n + 1; }), r.pulls.length > 1 ? 140 : 500);
        return () => clearInterval(t);
    }, [r?.id]);
    if (!r) return null;
    const n = r.pulls.length;
    const best = r.pulls.reduce((b, p) => (RARITY_ORDER.indexOf(p.rarity) > RARITY_ORDER.indexOf(b.rarity) ? p : b), r.pulls[0]!);
    return <div className={'defense-overlay defense-reveal is-' + best.rarity} style={cssVar({ '--rar': RARITY_COL[best.rarity] })}>
        <div className="defense-reveal__in">
            <div className="defense-rays" />
            <div className={'defense-pulls' + (n === 1 ? ' is-one' : '')}>
                {r.pulls.map((p, i) => {
                    const d = UNITS.get(p.unit)!;
                    return <div key={i} className={'defense-pull' + (i < shown ? ' is-in' : '')} style={cssVar({ '--rar': RARITY_COL[p.rarity] })}>
                        <Face def={d} size={n === 1 ? 'lg' : 'md'} />
                        <b>{d.name}</b>
                        <span>{RAR_NAME[p.rarity]}</span>
                        <i className={'defense-pull__res is-' + p.result}>{p.result === 'new' ? 'NEW' : p.result === 'star' ? '+1 star' : `+Echoes`}</i>
                    </div>;
                })}
            </div>
            {shown >= n && <div className="defense-reveal__btns">
                <button type="button" className="wk-btn wk-btn--leaf" onClick={() => A.closeReveal()}>Nice!</button>
                <button type="button" className={'wk-btn ' + (gems >= (n === 1 ? SUMMON_COST : TEN_COST) ? 'wk-btn--sky' : 'wk-btn--paper')} onClick={() => { A.closeReveal(); A.summon(n === 1 ? 1 : 10); }}><Icon name="repeat" />Again</button>
            </div>}
        </div>
    </div>;
}

// ---------------- the match ----------------

function MatchTop() {
    const m = use((s) => s.match);
    if (!m) return null;
    return <div className="defense-top">
        <div className="defense-wave wk-plate">
            <b>{m.title}</b>
            <span>{m.wave === 0 ? 'Get ready' : m.waves ? `Wave ${m.wave} of ${m.waves}` : `Wave ${m.wave}`}{m.next >= 0 ? ` · next in ${m.next}s` : ''}</span>
        </div>
        <div className="defense-gate wk-plate">
            <Icon name="shield" tone="red" />
            <div className="wk-bar" style={cssVar({ '--v': m.base / m.baseMax, '--fill': '#ff6b6b', '--fill-d': '#c92a2a' })} />
            <b className="wk-num">{m.base}</b>
        </div>
        {m.boss && <div className="defense-boss wk-plate">
            <b><Icon name="skull" />{m.boss.name}</b>
            <div className="wk-bar wk-bar--lg" style={cssVar({ '--v': m.boss.hp / m.boss.max, '--fill': '#cc5de8', '--fill-d': '#862e9c' })} />
            {m.boss.shield > 0 && <span><Icon name="shield" />{m.boss.shield} shield</span>}
        </div>}
    </div>;
}

function Cash() {
    const m = use((s) => s.match);
    if (!m) return null;
    return <div className="defense-cash wk-plate"><Icon name="coins" tone="sun" /><b className="wk-num">{short(m.cash)}</b></div>;
}

function Hotbar() {
    const slots = use((s) => s.slots), picked = use((s) => s.picked), touch = use((s) => s.touch), m = use((s) => s.match);
    if (!m) return null;
    return <div className="defense-hotbar">
        {slots.map((s) => {
            const d = UNITS.get(s.unit)!;
            const full = s.placed >= s.cap;
            return <button key={s.slot} type="button" className={'defense-hot' + (picked === s.slot ? ' is-on' : '') + (s.can && !full ? '' : ' is-no')}
                style={cssVar({ '--rar': RARITY_COL[d.rarity] })} onClick={() => A.pick(s.slot)} title={`${d.name}: ${d.blurb}`}>
                {!touch && <kbd className="wk-key wk-key--sm">{s.slot + 1}</kbd>}
                <Face def={d} size="sm" />
                <span className="defense-hot__cost"><Icon name="coins" />{s.cost}</span>
                <span className="defense-hot__cap">{s.placed}/{s.cap}</span>
            </button>;
        })}
        {m.phase !== 'won' && m.phase !== 'lost' && <button type="button" className={'wk-btn wk-btn--sm defense-skip ' + (m.mySkip ? 'wk-btn--leaf' : 'wk-btn--paper')} onClick={() => A.skip()}>
            <Icon name="fast" />{m.wave === 0 ? 'Start now' : 'Skip'}{m.players > 1 ? ` ${m.skips}/${m.players}` : ''}{!touch && <kbd className="wk-key wk-key--sm">G</kbd>}
        </button>}
        {m.phase !== 'won' && m.phase !== 'lost' && <Speed />}
        {picked >= 0 && <div className="defense-hint wk-plate">{touch ? 'Walk to the spot and tap PLACE' : 'Click the ground to place · Q to cancel'}</div>}
    </div>;
}

/** the match speed slider: 1x, 1.5x and 2x for everyone, 3x to 5x with the Turbo Speed pass. The host's only. */
function Speed() {
    const speed = use((s) => s.speed), host = use((s) => s.host);
    const acct = useStore(accountStore, (s) => s.acct);
    const pass = !!acct?.owned.includes(SPEED_PASS), wobux = acct?.wobux ?? 0, price = 1000;
    const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
    if (!host) return null;
    const at = Math.max(0, SPEEDS.indexOf(speed));
    const buy = async (): Promise<void> => { setBusy(true); setErr(null); const e = await A.buySpeedPass(); setBusy(false); if (e) setErr(e); };
    return <div className="defense-speed wk-plate">
        <div className="defense-speed__head"><Icon name="fast" /><b>{speedLabel(speed)}</b></div>
        <input type="range" min={0} max={SPEEDS.length - 1} step={1} value={at} aria-label="Match speed"
            style={cssVar({ '--free': (SPEEDS.indexOf(FREE_MAX) / (SPEEDS.length - 1)) })}
            className={'defense-speed__range' + (pass ? ' is-open' : '')}
            onChange={(e) => A.setSpeed(SPEEDS[Number(e.currentTarget.value)] ?? 1)} />
        <div className="defense-speed__stops">{SPEEDS.map((v) => <button key={v} type="button" className={(v === speed ? 'is-on' : '') + (!pass && v > FREE_MAX ? ' is-locked' : '')}
            onClick={() => A.setSpeed(v)} title={!pass && v > FREE_MAX ? 'Turbo Speed pass' : speedLabel(v)}>{!pass && v > FREE_MAX && <Icon name="lock" />}{speedLabel(v)}</button>)}</div>
        {!pass && <button type="button" disabled={!acct || busy} className={'wk-btn wk-btn--sm ' + (acct && wobux >= price ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => void buy()}
            title={acct ? 'Turbo Speed: 3x to 5x, yours for good' : 'Make a free account from the menu to buy passes'}>
            {busy ? 'Buying…' : <><Icon name="coins" />3x–5x · {price.toLocaleString('en-US')} Wobux</>}</button>}
        {err && <span className="defense-speed__err">{err}</span>}
    </div>;
}

function Card() {
    const c = use((s) => s.card), touch = use((s) => s.touch), cash = use((s) => s.match?.cash ?? 0), over = use((s) => !!s.results);
    if (!c || over) return null;
    const d = UNITS.get(c.unit)!;
    return <div className="defense-ucard wk-panel">
        <div className="defense-ucard__head">
            <Face def={d} />
            <div><b>{d.name}</b><span>Level {c.level + 1} of {c.top + 1}{c.mine ? '' : ` · ${c.owner}'s`}</span></div>
            <button type="button" className="wk-btn wk-btn--paper wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => A.closeCard()}><Icon name="close" /></button>
        </div>
        <ul className="defense-ucard__lines">{c.lines.map((l) => <li key={l}>{l}</li>)}<li>{c.kills} takedowns · {short(c.dealt)} damage</li></ul>
        {c.tree && <div className="defense-ucard__tree">
            <span>{c.tree.fruit} tree · {c.tree.have} / {c.tree.cap}</span>
            <div className="defense-ucard__bar"><i style={{ width: `${Math.min(100, (c.tree.have / Math.max(1, c.tree.cap)) * 100)}%` }} /></div>
        </div>}
        {c.mine && <>
            {c.tree && c.aj && <div className="defense-ucard__btns">
                <button type="button" className={'wk-btn wk-btn--sm ' + (c.tree.have > 0 ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.harvest()}>
                    <Icon name="coins" />Harvest · {c.tree.have}{!touch && <kbd className="wk-key wk-key--sm">C</kbd>}</button>
                <button type="button" className={'wk-btn wk-btn--sm ' + (c.aj.ready ? 'wk-btn--leaf' : 'wk-btn--paper')} onClick={() => A.callAj()}>
                    <Icon name="fast" />{c.aj.out > 0 ? `${c.aj.name} out · ${c.aj.out}s` : c.aj.ready ? `Call ${c.aj.name}` : `${c.aj.name} · ${c.aj.wait}s`}{!touch && <kbd className="wk-key wk-key--sm">V</kbd>}</button>
            </div>}
            {d.kind !== 'farm' && <div className="defense-modes">{TARGET_MODES.map((m) => <button key={m} type="button" className={'defense-mode' + (c.mode === m ? ' is-on' : '')} onClick={() => A.target(m)}>{MODE_NAME[m]}</button>)}</div>}
            <div className="defense-ucard__btns">
                {c.next !== null ? <button type="button" className={'wk-btn wk-btn--sm ' + (cash >= c.next ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.upgrade()}>
                    <Icon name="up" />Upgrade · {c.next}{!touch && <kbd className="wk-key wk-key--sm">F</kbd>}</button> : <span className="wk-tag wk-tag--sun">Max level</span>}
                <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => A.sell()}><Icon name="coins" />Sell · {c.sell}{!touch && <kbd className="wk-key wk-key--sm">X</kbd>}</button>
            </div>
            {c.nextNote && <span className="defense-ucard__note">Next: {c.nextNote}</span>}
        </>}
    </div>;
}

// ---------------- the unit manager ----------------

type Sort = 'placed' | 'level' | 'dps' | 'cost' | 'kills';
const SORT_NAME: Record<Sort, string> = { placed: 'Placed', level: 'Level', dps: 'Damage', cost: 'Upgrade cost', kills: 'Takedowns' };
const PLAN_NAME: Record<AutoPlan, string> = { cheap: 'Cheapest', even: 'Even out', power: 'Most power' };
const PLAN_NOTE: Record<AutoPlan, string> = {
    cheap: 'Buys the cheapest upgrade it can.',
    even: 'Keeps every unit at about the same level.',
    power: 'Buys the most damage per cash; farms last.',
};
const SORTS: Record<Sort, (a: ManagerRow, b: ManagerRow) => number> = {
    placed: (a, b) => a.uid - b.uid,
    level: (a, b) => b.level - a.level || a.uid - b.uid,
    dps: (a, b) => b.dps - a.dps || a.uid - b.uid,
    cost: (a, b) => (a.next ?? 1e12) - (b.next ?? 1e12) || a.uid - b.uid,
    kills: (a, b) => b.kills - a.kills || a.uid - b.uid,
};

/** the button that opens the manager, with what needs me: abilities ready, full trees, upgrades I can buy */
function MgrButton() {
    const m = use((s) => s.match), army = use((s) => s.army), open = use((s) => s.mgr), touch = use((s) => s.touch), over = use((s) => !!s.results);
    const auto = use((s) => s.auto);
    if (!m || over) return null;
    const pilot = auto.upgrade || auto.harvest || auto.ability || auto.skip;
    return <button type="button" className={'defense-mgrbtn wk-btn wk-btn--sm ' + (open ? 'wk-btn--sky' : 'wk-btn--paper')} onClick={() => A.manager()} aria-pressed={open}>
        <Icon name="menu" />Units <span className="defense-mgrbtn__n">{army.placed}</span>
        {pilot && <span className="defense-mgrbtn__dot is-auto" title="Autopilot on"><Icon name="robot" /></span>}
        {army.ready > 0 && <span className="defense-mgrbtn__dot is-ready" title="Abilities ready">{army.ready}</span>}
        {army.full > 0 && <span className="defense-mgrbtn__dot is-full" title="Trees full">{army.full}</span>}
        {!touch && <kbd className="wk-key wk-key--sm">M</kbd>}
    </button>;
}

function Bar({ v, fill, dark, label }: { v: number; fill: string; dark: string; label: string }) {
    return <div className="defense-mbar" title={label}>
        <div className="defense-mbar__fill" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: `linear-gradient(90deg, ${dark}, ${fill})` }} />
        <span>{label}</span>
    </div>;
}

function Row({ r, cash, confirm, onSell }: { r: ManagerRow; cash: number; confirm: boolean; onSell: () => void }) {
    const d = UNITS.get(r.unit)!;
    const ab = r.ability;
    return <li className={'defense-mrow' + (r.mine ? '' : ' is-theirs') + (r.focus ? ' is-focus' : '')}>
        <div className="defense-mrow__head">
            <button type="button" className="defense-mrow__face" onClick={() => A.mLocate(r.uid)} title="Show me"><Face def={d} size="sm" /></button>
            <div className="defense-mrow__name">
                <b>{d.name}</b>
                <span>
                    <span className="defense-pips" aria-label={`Level ${r.level + 1} of ${r.top + 1}`}>{Array.from({ length: r.top + 1 }, (_, i) => <i key={i} className={i <= r.level ? 'is-on' : ''} />)}</span>
                    {r.mine ? '' : ` ${r.owner}'s`}
                </span>
            </div>
            <div className="defense-mrow__tags">
                {r.sleep > 0 && <span className="wk-tag wk-tag--grape"><Icon name="zzz" />{r.sleep}s</span>}
                {r.focus && <span className="wk-tag wk-tag--sun"><Icon name="star" />Focus</span>}
                {r.mine && r.auto && !r.focus && <span className="wk-tag wk-tag--sky"><Icon name="robot" />Auto</span>}
            </div>
            <button type="button" className="defense-ibtn is-on" onClick={() => A.mLocate(r.uid)} title="Show me" aria-label="Show me"><Icon name="crosshair" /></button>
            {r.mine && <button type="button" className={'wk-btn wk-btn--sm defense-mrow__sell ' + (confirm ? 'wk-btn--berry' : 'wk-btn--paper')} onClick={onSell} title={`Sell for ${r.sell}`} aria-label={`Sell for ${r.sell}`}><Icon name="trash" />{confirm ? 'Sure?' : short(r.sell)}</button>}
        </div>
        <div className="defense-mrow__stats">
            {r.dps > 0 && <span><Icon name="sword" />{short(r.dps)}/s</span>}
            {r.every > 0 && <span><Icon name="timer" />{r.every.toFixed(2)}s</span>}
            {r.income > 0 && <span><Icon name="coins" />+{short(r.income)}/wave</span>}
            <span><Icon name="skull" />{r.kills}</span>
            <span><Icon name="fire" />{short(r.dealt)}</span>
        </div>
        {(ab || r.tree) && <div className="defense-mrow__bars">
            {ab && <Bar v={ab.out > 0 ? 1 : 1 - ab.wait / Math.max(1, ab.cooldown)} fill={ab.out > 0 ? '#ffd43b' : ab.ready ? '#69db7c' : '#74c0fc'} dark={ab.out > 0 ? '#f08c00' : ab.ready ? '#2b8a3e' : '#1971c2'}
                label={ab.out > 0 ? `${ab.name} out · ${ab.out}s` : ab.ready ? `${ab.name} ready` : `${ab.name} in ${ab.wait}s`} />}
            {r.tree && <Bar v={r.tree.have / Math.max(1, r.tree.cap)} fill="#ffd43b" dark="#ff8a5c" label={`Tree ${r.tree.have} / ${r.tree.cap}${r.tree.have >= r.tree.cap && r.tree.have > 0 ? ' · full' : ''}`} />}
        </div>}
        {r.mine && <div className="defense-mrow__btns">
            {r.next !== null
                ? <button type="button" className={'wk-btn wk-btn--sm ' + (cash >= r.next ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.mUpgrade(r.uid)} title="Upgrade one level"><Icon name="up" />{short(r.next)}</button>
                : <span className="wk-tag wk-tag--sun">Max</span>}
            {r.next !== null && r.max.n > 1 && <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => A.mUpgrade(r.uid, true)} title={`Upgrade ${r.max.n} levels for ${r.max.cost}`}><Icon name="fast" />+{r.max.n}</button>}
            {r.targets && <button type="button" className="defense-mode is-on" onClick={() => A.mTarget(r.uid, TARGET_MODES[(TARGET_MODES.indexOf(r.mode) + 1) % TARGET_MODES.length]!)} title="Change target">
                <Icon name="target" />{MODE_NAME[r.mode]}</button>}
            {ab && <button type="button" className={'wk-btn wk-btn--sm ' + (ab.ready && ab.out <= 0 ? 'wk-btn--leaf' : 'wk-btn--paper')} onClick={() => A.mAbility(r.uid)} title={`Call ${ab.name}`}><Icon name="bolt" /></button>}
            {r.tree && <button type="button" className={'wk-btn wk-btn--sm ' + (r.tree.have > 0 ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.mHarvest(r.uid)} title="Harvest the tree"><Icon name="tree" />{r.tree.have}</button>}
            <span className="defense-mrow__sp" />
            <button type="button" className={'defense-ibtn' + (r.focus ? ' is-on' : '')} onClick={() => A.mFocus(r.uid)} title="Focus: auto-upgrade this one first (puts it in auto-upgrade)" aria-label="Focus" aria-pressed={r.focus}><Icon name="star" /></button>
            <button type="button" className={'defense-ibtn' + (r.auto ? ' is-on' : '')} onClick={() => A.mAuto(r.uid)} title={r.auto ? 'In auto-upgrade (click to take it out)' : 'Held: click to let the autopilot upgrade it'} aria-label="Auto-upgrade" aria-pressed={r.auto}><Icon name="robot" /></button>
        </div>}
    </li>;
}

function Autopilot() {
    const a = use((s) => s.auto), rows = use((s) => s.rows);
    const [more, setMore] = useState(false);
    const inAuto = rows.filter((r) => r.mine && r.auto).length;
    const sw = (k: 'upgrade' | 'harvest' | 'ability' | 'skip', icon: Parameters<typeof Icon>[0]['name'], label: string, title: string) =>
        <button type="button" className={'defense-auto' + (a[k] ? ' is-on' : '')} aria-pressed={a[k]} onClick={() => A.setAuto({ [k]: !a[k] })} title={title}><Icon name={icon} />{label}</button>;
    const ri = RESERVES.indexOf(a.reserve);
    return <div className="defense-mbox">
        <div className="defense-mbox__row">
            <b><Icon name="robot" tone="sky" />Autopilot</b>
            <button type="button" className="defense-ibtn" onClick={() => setMore(!more)} aria-expanded={more} aria-label="Autopilot settings" title="Autopilot settings"><Icon name="settings" /></button>
        </div>
        <div className="defense-autos">
            {sw('upgrade', 'up', 'Upgrade', 'Spend cash on upgrades by the plan below')}
            {sw('ability', 'bolt', 'Abilities', 'Call abilities as soon as they are ready during a wave')}
            {sw('harvest', 'tree', 'Harvest', 'Harvest trees when they are full')}
            {sw('skip', 'fast', 'Skip', 'Vote to skip to the next wave every time')}
        </div>
        {a.upgrade && <span className="defense-mnote">{inAuto
            ? `Upgrading ${inAuto} unit${inAuto > 1 ? 's' : ''}.`
            : <>No units added yet: tap <Icon name="robot" /> on a unit to let the autopilot upgrade it.</>}</span>}
        {more && <div className="defense-mbox__more">
            <span className="defense-mlabel">Upgrade plan</span>
            <div className="defense-modes">{AUTO_PLANS.map((p) => <button key={p} type="button" className={'defense-mode' + (a.plan === p ? ' is-on' : '')} onClick={() => A.setAuto({ plan: p })}>{PLAN_NAME[p]}</button>)}</div>
            <span className="defense-mnote">{PLAN_NOTE[a.plan]} Only units you add with <Icon name="robot" /> are upgraded; focused ones <Icon name="star" /> come first and are saved up for.</span>
            <span className="defense-mlabel">Keep in reserve</span>
            <div className="defense-step">
                <button type="button" className="defense-ibtn" disabled={ri <= 0} onClick={() => A.setAuto({ reserve: RESERVES[ri - 1]! })} aria-label="Less"><Icon name="minus" /></button>
                <b><Icon name="coins" tone="sun" />{a.reserve}</b>
                <button type="button" className="defense-ibtn" disabled={ri >= RESERVES.length - 1} onClick={() => A.setAuto({ reserve: RESERVES[ri + 1]! })} aria-label="More"><Icon name="plus" /></button>
            </div>
        </div>}
    </div>;
}

function Manager() {
    const open = use((s) => s.mgr), rows = use((s) => s.rows), army = use((s) => s.army), cash = use((s) => s.match?.cash ?? 0), over = use((s) => !!s.results);
    const touch = use((s) => s.touch);
    const [sort, setSort] = useState<Sort>('placed');
    const [kind, setKind] = useState<string | null>(null);
    const [everyone, setEveryone] = useState(false);
    const [confirm, setConfirm] = useState<number | 'all' | null>(null);
    useEffect(() => { if (confirm === null) return; const t = setTimeout(() => setConfirm(null), 2500); return () => clearTimeout(t); }, [confirm]);
    if (!open || over) return null;

    const mine = rows.filter((r) => r.mine);
    const theirs = rows.length - mine.length;
    const kinds = [...new Set(mine.map((r) => r.unit))];
    const pool = everyone ? rows : mine;
    const shown = pool.filter((r) => !kind || r.unit === kind).sort(SORTS[sort]);
    const ids = shown.filter((r) => r.mine).map((r) => r.uid);
    const canUp = shown.filter((r) => r.mine && r.next !== null && r.next <= cash).length;
    const readyN = shown.filter((r) => r.mine && r.ability?.ready && r.ability.out <= 0).length;
    const treeN = shown.filter((r) => r.mine && r.tree && r.tree.have > 0).length;
    const autoAll = ids.length > 0 && shown.every((r) => !r.mine || r.auto);
    const sell = (uid: number | 'all'): void => {
        if (confirm !== uid) { setConfirm(uid); return; }
        setConfirm(null);
        if (uid === 'all') A.allSell(ids); else A.mSell(uid);
    };
    const pick = (e: React.ChangeEvent<HTMLSelectElement>, f: (v: string) => void): void => { f(e.currentTarget.value); e.currentTarget.blur(); };

    return <div className="defense-mgr wk-panel wk-scroll" role="dialog" aria-label="Unit manager">
        <div className="defense-mgr__head">
            <b>Unit Manager</b>
            <span className="defense-mgr__count">{army.placed}{army.maxPlaced < 99 ? ` / ${army.maxPlaced}` : ''} placed</span>
            <button type="button" className="wk-btn wk-btn--paper wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => A.manager(false)}>{touch ? <Icon name="close" /> : <kbd className="wk-key wk-key--sm">M</kbd>}</button>
        </div>
        <div className="defense-mgr__sum">
            <span title="Damage a second, all my units"><Icon name="sword" tone="berry" /><b>{short(army.dps)}</b>/s</span>
            <span title="Cash a wave from farms"><Icon name="coins" tone="sun" /><b>+{short(army.income)}</b>/wave</span>
            <span title="What selling everything would pay"><Icon name="tag" tone="leaf" /><b>{short(army.worth)}</b> worth</span>
        </div>
        <Autopilot />
        <div className="defense-mgr__filters">
            <button type="button" className={'defense-mode' + (kind === null ? ' is-on' : '')} onClick={() => setKind(null)}>All {mine.length}</button>
            {kinds.map((k) => { const d = UNITS.get(k)!; return <button key={k} type="button" className={'defense-mode' + (kind === k ? ' is-on' : '')} onClick={() => setKind(kind === k ? null : k)}>{d.name.split(' ')[0]} {mine.filter((r) => r.unit === k).length}</button>; })}
            {theirs > 0 && <button type="button" className={'defense-mode' + (everyone ? ' is-on' : '')} onClick={() => setEveryone(!everyone)} title="Show my teammates' units too"><Icon name="people" />Team {theirs}</button>}
            <label className="defense-msel"><Icon name="ranking" /><select value={sort} onChange={(e) => pick(e, (v) => setSort(v as Sort))} aria-label="Sort by">
                {(Object.keys(SORT_NAME) as Sort[]).map((k) => <option key={k} value={k}>{SORT_NAME[k]}</option>)}</select></label>
        </div>
        {ids.length > 0 && <div className="defense-mgr__bulk">
            <button type="button" className={'wk-btn wk-btn--sm ' + (canUp ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => A.allUpgrade(ids)} title="One level for each, cheapest first, while cash lasts"><Icon name="up" />All{canUp ? ` ${canUp}` : ''}</button>
            {readyN > 0 && <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => A.allAbility(ids)} title="Call every ready ability"><Icon name="bolt" />{readyN}</button>}
            {treeN > 0 && <button type="button" className="wk-btn wk-btn--sm wk-btn--sun" onClick={() => A.allHarvest(ids)} title="Harvest every tree"><Icon name="tree" />{treeN}</button>}
            <label className="defense-msel" title="Set the target of every unit shown"><Icon name="target" /><select value="" onChange={(e) => pick(e, (v) => A.allTarget(ids, v as typeof TARGET_MODES[number]))} aria-label="Target for all">
                <option value="" disabled>Target all</option>
                {TARGET_MODES.map((m) => <option key={m} value={m}>{MODE_NAME[m]}</option>)}</select></label>
            <button type="button" className={'defense-ibtn' + (autoAll ? ' is-on' : '')} onClick={() => A.allAuto(ids, !autoAll)} title={autoAll ? 'Take all shown out of auto-upgrade' : 'Put all shown in auto-upgrade'} aria-label="Auto-upgrade all shown" aria-pressed={autoAll}><Icon name="robot" /></button>
            <span className="defense-mrow__sp" />
            <button type="button" className={'wk-btn wk-btn--sm ' + (confirm === 'all' ? 'wk-btn--berry' : 'wk-btn--paper')} onClick={() => sell('all')} title="Sell every unit shown"><Icon name="trash" />{confirm === 'all' ? `Sell ${ids.length}?` : 'Sell all'}</button>
        </div>}
        <ul className="defense-mgr__list">
            {shown.map((r) => <Row key={r.uid} r={r} cash={cash} confirm={confirm === r.uid} onSell={() => sell(r.uid)} />)}
            {!shown.length && <li className="defense-mgr__empty"><Icon name="info" />{rows.length ? 'Nothing matches.' : `No units yet. Pick one with ${touch ? 'the bar below' : '1-6'} and place it by the road.`}</li>}
        </ul>
    </div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    const R = r.rewards;
    return <div className="defense-overlay">
        <div className={'defense-panel defense-results wk-panel wk-pop-in' + (r.won ? ' is-won' : ' is-lost')} role="dialog" aria-label="Results">
            <h2>{r.won ? 'Victory!' : 'The gate fell'}</h2>
            <span className="defense-results__sub">{r.title} · {r.waves} waves held</span>
            <div className="defense-results__got">
                {R.gems > 0 && <span><Icon name="diamond" tone="sky" />{R.gems} gems</span>}
                {R.gold > 0 && <span><Icon name="coins" tone="sun" />{R.gold} gold</span>}
                {R.xp > 0 && <span><Icon name="star" tone="grape" />{R.xp} XP each</span>}
                {R.crystals > 0 && <span><Icon name="sparkle" tone="grape" />{R.crystals} crystals</span>}
                {Object.entries(R.mats).map(([k, n]) => <span key={k}><Icon name="cube" tone="tang" />{n} {MAT_NAME[k] ?? k}</span>)}
            </div>
            {R.lines.length > 0 && <ul className="defense-results__lines">{R.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            <button type="button" className="wk-btn wk-btn--leaf" onClick={() => A.closeResults()}><Icon name="home" />Back</button>
        </div>
    </div>;
}

export function Hud() {
    const on = use((s) => s.on), screen = use((s) => s.screen), panel = use((s) => s.panel);
    if (!on) return null;
    return <div className="defense-hud">
        {screen === 'hub' ? <>
            <Wallet />
            <HubMenu />
            {panel === 'play' && <PlayPanel />}
            {panel === 'summon' && <SummonPanel />}
            {panel === 'units' && <UnitsPanel />}
            {panel === 'quests' && <QuestsPanel />}
            <Reveal />
        </> : <>
            <Cash />
            <MatchTop />
            <Hotbar />
            <MgrButton />
            <Manager />
            <Card />
            <Results />
        </>}
        <Banner />
        <Msg />
    </div>;
}
