// The Wobble Defense HUD. In the hub: currencies, the Play / Summon / Units / Quests panels and the summon
// reveal. In a match: the wave and the gate, the boss bar, the hotbar of my team, the card of the unit I
// picked, banners and the results. It only reads the store and calls defenseActions; match.ts does the rest.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { TARGET_MODES, RARITY_ORDER, type Rarity, type UnitDef } from './core/defs';
import { levelsOf, maxLevel } from './core/stats';
import { mechUses } from './core/mechanics/index';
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
import { portrait, portraitNow } from './view/portrait';
import type { Selection } from './net/protocol';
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

/** a unit's portrait (view/portrait.ts: its own model's head and chest) on a rarity rim; its outfit colours and
 *  initial until the portrait is drawn, or where it can't be */
function Face({ def, size = 'md', dim }: { def: UnitDef; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
    const [url, setUrl] = useState(() => portraitNow(def.id));
    useEffect(() => {
        let live = true;
        setUrl(portraitNow(def.id));
        void portrait(def).then((u) => { if (live) setUrl(u); });
        return () => { live = false; };
    }, [def]);
    return <span className={`defense-face defense-face--${size}` + (dim ? ' is-dim' : '') + (url ? ' has-pic' : '')}
        style={cssVar({ '--c1': def.look.col, '--c2': def.look.col2, '--hair': def.look.hair, '--rar': RARITY_COL[def.rarity] })}>
        {url ? <img src={url} alt="" draggable={false} /> : <><i className="defense-face__hair" /><b>{def.name[0]}</b></>}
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
                    <ol className="defense-levels">{lv.map((l, i) => <li key={i}><span>{i === 0 ? 'Place' : `Lv ${i + 1}`} · {l.cost}</span>{l.damage ? <span>{l.damage} dmg</span> : null}{l.income ? <span>+{l.income}/wave{d.kind === 'stash' ? ' (tree)' : ''}</span> : null}{mechUses(l).map(({ m, spec }) => m.describe ? <span key={m.key}>{m.describe(spec)}</span> : null)}{l.note ? <em>{l.note}</em> : null}</li>)}</ol>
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
        {picked >= 0 && <div className="defense-hint wk-plate">{touch ? 'Walk to the spot and tap PLACE' : 'Click the ground to place · Q to cancel'}</div>}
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
        {c.bars.map((b) => <div key={b.label} className="defense-ucard__tree">
            <span>{b.label} · {b.have} / {b.cap}</span>
            <div className="defense-ucard__bar"><i style={{ width: `${Math.min(100, (b.have / Math.max(1, b.cap)) * 100)}%` }} /></div>
        </div>)}
        {c.mine && <>
            {c.actions.length > 0 && <div className="defense-ucard__btns">
                {c.actions.map((a, i) => <button key={a.id} type="button" className={'wk-btn wk-btn--sm ' + (a.ready ? `wk-btn--${a.tone}` : 'wk-btn--paper')} onClick={() => A.act(a.id)}>
                    <Icon name={a.icon} />{a.label}{!touch && i < 2 && <kbd className="wk-key wk-key--sm">{i === 0 ? 'C' : 'V'}</kbd>}</button>)}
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
            <Card />
            <Results />
        </>}
        <Banner />
        <Msg />
    </div>;
}
