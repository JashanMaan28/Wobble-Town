// Wobble RNG's big panel: my auras (put one on), potions (buy with Wobux, drink), charms (made from auras) and the
// index of every aura there is. Everything here asks the server (state/rng.ts); the answer comes back as a new view.

import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { AURAS, TIERS, oddsText, showsInTown, tierRank, type Aura } from '../../../shared/rng/auras';
import { BIOMES } from '../../../shared/rng/biomes';
import { DROPS } from '../../../shared/rng/drops';
import { SHOP } from '../../../shared/shop';
import { useThumb } from '../common/thumbs';
import { modelsLoaded, whenModelsLoaded } from '../../engine/avatar/models';
import { DEFAULT_AVATAR } from '../../engine/avatar/items';
import { useApp } from '../app';
import { CHARMS, MAX_BUY, POTIONS, POTION_IDS, boostsOf, type PotionId } from '../../../shared/rng/boosts';
import { canCraft, luckNow } from '../../../shared/rng/roll';
import { AURA } from '../../../shared/rng/auras';
import { Button } from '../kit/Button';
import { Dialog } from '../kit';
import { cx } from '../kit/cx';
import { accountStore } from '../../state/account';
import { buyPotion, closeRngPanel, craftCharm, drinkPotion, rngStore, serverNow, wearAura, type RngPanel as Tab } from '../../state/rng';
import { AuraName, auraVars, fmtLeft, fmtLuck } from './names';
import { buySfx, craftSfx, drinkSfx, equipSfx, uiTap } from './sfx';
import './rng.css';

const TABS: { id: Tab; name: string }[] = [{ id: 'auras', name: 'My auras' }, { id: 'potions', name: 'Potions' }, { id: 'charms', name: 'Charms' }, { id: 'index', name: 'Index' }, { id: 'drops', name: 'Drops' }];
const BY_RARITY = [...AURAS].sort((a, b) => b.n - a.n);

function Auras() {
    const { sound } = useApp().engine;
    const s = useStore(rngStore, (x) => x.view?.s);
    if (!s) return <p className="rng-empty">Connecting…</p>;
    const mine = BY_RARITY.filter((a) => (s.a[a.id] ?? 0) > 0);
    if (!mine.length) return <p className="rng-empty">Nothing yet. Roll at the Lucky Shrine!</p>;
    return (
        <>
            <p className="rng-note">Wear one and everyone sees it in the shrine's grounds; Rare and rarer show all over town.</p>
            <div className="rng-grid">
                {mine.map((a) => {
                    const on = s.eq === a.id;
                    return (
                        <div key={a.id} className={cx('rng-card', on && 'is-on')} style={auraVars(a)}>
                            <div className="rng-card__tier">{TIERS[a.tier].name}{a.biome && <span> · {BIOMES[a.biome].name}</span>}</div>
                            <AuraName a={a} />
                            <div className="rng-card__odds">{oddsText(a.n)}</div>
                            <div className="rng-card__foot">
                                <span className="rng-card__n">×{(s.a[a.id] ?? 0).toLocaleString('en-US')}</span>
                                {on ? <Button size="sm" tone="paper" onClick={() => { equipSfx(sound, ''); wearAura(''); }}>Take off</Button>
                                    : <Button size="sm" tone="leaf" onClick={() => { equipSfx(sound, a.id); wearAura(a.id); }} title={showsInTown(a.id) ? 'Shows all over town' : 'Shows in the shrine\'s grounds'}>Wear</Button>}
                            </div>
                        </div>
                    );
                })}
            </div>
        </>
    );
}

function Potions() {
    const { sound } = useApp().engine;
    const s = useStore(rngStore, (x) => x.view?.s);
    const guest = useStore(rngStore, (x) => x.view?.guest ?? true);
    const wobux = useStore(accountStore, (x) => x.acct?.wobux ?? 0);
    const [n, setN] = useState(1);
    const now = serverNow();
    if (!s) return <p className="rng-empty">Connecting…</p>;
    const fxLeft = (id: PotionId): number => (id === 'starburst' ? 0 : Math.max(0, (s.fx[id] ?? 0) - now));
    return (
        <>
            <p className="rng-note">{guest ? 'Log in to buy potions with Wobux.' : <>You have <b>{wobux.toLocaleString('en-US')} Wobux</b>. Timed potions stack up to an hour. Every 500th roll gives a free Clover Tonic.</>}</p>
            <div className="rng-buyn">Buy <Button size="sm" tone={n === 1 ? 'sun' : 'plate'} onClick={() => setN(1)}>1</Button><Button size="sm" tone={n === 5 ? 'sun' : 'plate'} onClick={() => setN(5)}>5</Button><Button size="sm" tone={n === MAX_BUY ? 'sun' : 'plate'} onClick={() => setN(MAX_BUY)}>{MAX_BUY}</Button> at a time</div>
            <div className="rng-list">
                {POTION_IDS.map((id) => {
                    const P = POTIONS[id], have = s.p[id] ?? 0, left = fxLeft(id), waiting = id === 'starburst' && (s.fx.star ?? 0) > 0;
                    return (
                        <div key={id} className="rng-row" style={{ '--c': P.col } as CSSProperties}>
                            <span className="rng-potion" aria-hidden="true" />
                            <div className="rng-row__main">
                                <b>{P.name}</b> <span className="rng-row__sub">{P.line}</span>
                                <div className="rng-row__sub">{have ? `You have ${have}` : 'None in your bag'}{left > 0 && ` · on for ${fmtLeft(left)}`}{waiting && ' · waiting on your next roll'}</div>
                            </div>
                            <Button size="sm" tone="sun" disabled={guest || wobux < P.price * n} onClick={() => { buySfx(sound); buyPotion(id, n); }}>{(P.price * n).toLocaleString('en-US')} Wobux</Button>
                            <Button size="sm" tone="leaf" disabled={!have || waiting} onClick={() => { drinkSfx(sound, id); drinkPotion(id); }}>Drink</Button>
                        </div>
                    );
                })}
            </div>
        </>
    );
}

function Charms() {
    const { sound } = useApp().engine;
    const s = useStore(rngStore, (x) => x.view?.s);
    const [sure, setSure] = useState<string | null>(null);
    if (!s) return <p className="rng-empty">Connecting…</p>;
    return (
        <>
            <p className="rng-note">A charm lasts for good. Making one uses up the auras in its recipe (never the last of the one you're wearing).</p>
            <div className="rng-list">
                {CHARMS.map((c) => {
                    const made = s.ch.includes(c.id), why = made ? '' : canCraft(s, c.id);
                    const fx = [c.luck && `+${Math.round(c.luck * 100)}% luck`, c.speed && `+${Math.round(c.speed * 100)}% roll speed`].filter(Boolean).join(', ');
                    // a recipe that uses up a rare aura asks first
                    const precious = Object.keys(c.need).some((id) => tierRank(AURA.get(id)!.tier) >= tierRank('epic'));
                    return (
                        <div key={c.id} className={cx('rng-row', made && 'is-made')} style={{ '--c': c.col } as CSSProperties}>
                            <span className="rng-charm" aria-hidden="true" />
                            <div className="rng-row__main">
                                <b>{c.name}</b> <span className="rng-row__sub">{fx}</span>
                                <div className="rng-recipe">
                                    {Object.entries(c.need).map(([id, n]) => {
                                        const a = AURA.get(id)!, have = s.a[id] ?? 0;
                                        return <span key={id} className={cx('rng-recipe__i', have >= n && 'is-ok')}><AuraName a={a} /> {Math.min(have, n)}/{n}</span>;
                                    })}
                                    {c.after && !s.ch.includes(c.after) && <span className="rng-recipe__i">after the {CHARMS.find((x) => x.id === c.after)!.name}</span>}
                                </div>
                            </div>
                            {made ? <span className="rng-made">Made</span>
                                : <Button size="sm" tone="sky" disabled={!!why} title={why || 'Make it'} onClick={() => { if (precious) { uiTap(sound); setSure(c.id); } else { craftSfx(sound); craftCharm(c.id); } }}>Make</Button>}
                        </div>
                    );
                })}
            </div>
            {sure && (
                <Dialog label="Make the charm?" title="Make it?" tone="sun" onClose={() => setSure(null)}>
                    <p className="rng-note">This uses up rare auras ({Object.entries(CHARMS.find((x) => x.id === sure)!.need).map(([id, n]) => `${n} ${AURA.get(id)!.name}`).join(', ')}). They don't come back.</p>
                    <div className="rng-confirm"><Button tone="paper" onClick={() => setSure(null)}>Not now</Button><Button tone="sun" onClick={() => { craftSfx(sound); craftCharm(sure); setSure(null); }}>Make it</Button></div>
                </Dialog>
            )}
        </>
    );
}

const mannequin = { ...DEFAULT_AVATAR, hair: 'buzz' } as const;

function DropCard({ drop, owned }: { drop: typeof DROPS[number]; owned: boolean }) {
    const { engine } = useApp();
    const item = SHOP.get(drop.id)!;
    const url = useThumb(`drop:${drop.id}`, () => item.slot === 'gumpass' ? '' : engine.thumbnails.item(item.slot, drop.id, mannequin, 160));
    return (
        <div className="rng-drop" data-tier={item.tier}>
            <span className="rng-ix__tier">{owned ? 'Owned' : item.tier}</span>
            <div className="rng-drop__art">{url && <img src={url} alt="" />}</div>
            <strong>{item.name}</strong>
            <span className="rng-ix__odds">{oddsText(drop.n)}</span>
            {drop.biome && <span className="rng-ix__biome">{BIOMES[drop.biome].name} only</span>}
        </div>
    );
}

function Drops() {
    const owned = useStore(accountStore, state => state.acct?.owned);
    const [ready, setReady] = useState(modelsLoaded);
    useEffect(() => { whenModelsLoaded(() => setReady(true)); }, []);
    if (!ready) return <p className="rng-note">Loading the collection…</p>;
    return <>
        <p className="rng-note">{owned ? `${DROPS.filter(drop => owned.includes(drop.id)).length} of ${DROPS.length} owned.` : 'Log in to collect drops.'} Base odds per roll, in addition to your aura. Try them on in the Locker.</p>
        <div className="rng-drops">{DROPS.map(drop => <DropCard key={drop.id} drop={drop} owned={!!owned?.includes(drop.id)} />)}</div>
    </>;
}

function Index() {
    const s = useStore(rngStore, (x) => x.view?.s);
    const found = (a: Aura) => s && Object.hasOwn(s.a, a.id);
    const n = AURAS.filter((a) => found(a)).length;
    return (
        <>
            <p className="rng-note">Found <b>{n}</b> of {AURAS.length}. Weather auras only come in their weather (or during The Big Wobble).</p>
            <div className="rng-index">
                {[...AURAS].sort((a, b) => a.n - b.n).map((a) => (
                    <div key={a.id} className={cx('rng-ix', !found(a) && 'is-locked')} style={auraVars(a)} title={found(a) ? a.line : 'Not found yet'}>
                        <span className="rng-ix__tier">{TIERS[a.tier].name}</span>
                        {found(a) ? <AuraName a={a} /> : <span className="rng-name rng-name--locked">???</span>}
                        <span className="rng-ix__odds">{oddsText(a.n)}</span>
                        {a.biome && <span className="rng-ix__biome">{BIOMES[a.biome].name}</span>}
                    </div>
                ))}
            </div>
        </>
    );
}

export function RngPanel() {
    const { sound } = useApp().engine;
    const tab = useStore(rngStore, (x) => x.panel);
    const view = useStore(rngStore, (x) => x.view);
    const biome = useStore(rngStore, (x) => x.biome);
    const autoWear = useStore(rngStore, (x) => x.autoWear);
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((k) => k + 1), 1000); return () => clearInterval(t); }, []);
    if (!tab) return null;
    const now = serverNow(), s = view?.s;
    const luck = s && biome ? luckNow(s, biome.b, now) : 1;
    const speed = s ? boostsOf(s.fx, s.ch, now).speed : 1;
    const best = s?.best ? AURA.get(s.best) : null;
    return (
        <Dialog className="rng-panel" label="Wobble RNG" title="Wobble RNG" tone="grape" onClose={closeRngPanel}>
            <div className="rng-stats">
                <span>{(s?.rolls ?? 0).toLocaleString('en-US')} rolls</span>
                <span>Luck {fmtLuck(luck)}</span>
                {speed > 1.001 && <span>Speed ×{Math.round(speed * 100) / 100}</span>}
                {biome && <span>{BIOMES[biome.b].name} · {fmtLeft(biome.until - now)} · next {BIOMES[biome.nx].name}</span>}
                {best && <span>Best: <AuraName a={best} /></span>}
            </div>
            <div className="rng-tabs" role="tablist">
                {TABS.map((t) => <Button key={t.id} size="sm" tone={tab === t.id ? 'grape' : 'paper'} role="tab" aria-selected={tab === t.id} onClick={() => { uiTap(sound); rngStore.setState({ panel: t.id }); }}>{t.name}</Button>)}
            </div>
            <div className="rng-body" key={tab}>
                {tab === 'auras' && <Auras />}
                {tab === 'potions' && <Potions />}
                {tab === 'charms' && <Charms />}
                {tab === 'index' && <Index />}
                {tab === 'drops' && <Drops />}
            </div>
            <label className="rng-opt"><input type="checkbox" checked={autoWear} onChange={(e) => rngStore.setState({ autoWear: e.target.checked })} /> Put on each new best aura when I roll it</label>
        </Dialog>
    );
}

export default RngPanel;
