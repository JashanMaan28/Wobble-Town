// The admin Powers tab's Wobble RNG cheats. Every one is done by the server (server/rng.ts cheat()), which only
// listens to an admin's connection: my own luck, fast rolls and a rigged next roll (for this connection, until I log
// out), the weather over the Lucky Shrine, and gifts (auras, potions, charms, drops, a reset) to me or any account.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { AURAS, TIERS, shortOdds } from '../../../shared/rng/auras';
import { BIOMES, BIOME_IDS, type BiomeId } from '../../../shared/rng/biomes';
import { MAX_POTIONS, POTIONS, POTION_IDS } from '../../../shared/rng/boosts';
import { rngHi, rngStore } from '../../state/rng';
import { toast } from '../../state/hud';
import { Button, Chips, Panel, Switch, Tag } from '../kit';
import { adminAct } from './admin';

const LUCK = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 1_000_000_000];
const luckLabel = (n: number): string => n >= 1e9 ? '×1B' : n >= 1e6 ? `×${n / 1e6}M` : n >= 1e3 ? `×${n / 1e3}K` : `×${n}`;
/** rarest last, as the index lists them */
const BY_ODDS = [...AURAS].sort((a, b) => a.n - b.n);

const rng = (k: string, args: Record<string, string | number | boolean> = {}): void => adminAct('rng', { k, ...args });

function AuraPick({ value, onChange, label }: { value: string; onChange: (id: string) => void; label: string }) {
    return (
        <select className="wk-input admsel" value={value} onChange={(e) => onChange(e.currentTarget.value)} aria-label={label}>
            {BY_ODDS.map((a) => <option key={a.id} value={a.id}>{a.name} · {TIERS[a.tier].name} · {shortOdds(a.n)}</option>)}
        </select>
    );
}

export function AdminRng() {
    const view = useStore(rngStore, (s) => s.view);
    const biome = useStore(rngStore, (s) => s.biome);
    const c = view?.cheat;
    const [rig, setRig] = useState(BY_ODDS[BY_ODDS.length - 1]!.id);
    const [u, setU] = useState('');
    const [give, setGive] = useState(BY_ODDS[BY_ODDS.length - 1]!.id);
    const [n, setN] = useState('1');
    const [sure, setSure] = useState(false);
    // the cheats show what the server says they are, so ask for my rolling if nothing has yet
    useEffect(() => { if (!rngStore.getState().view) rngHi(); }, []);
    const who = u.trim();
    const to: Record<string, string> = who ? { u: who } : {};
    const whom = who || 'me';
    const on = !!c && (c.luck > 1 || c.fast || !!c.rig || c.loud);
    return (
        <Panel ribbon="Wobble RNG" icon="star" tone="grape" className="admsec admsec--wide" right={on ? <Tag tone="berry">cheats on</Tag> : undefined}>
            <p className="wk-muted">Cheats for the Lucky Shrine. Your own ones last until you log out of admin. Rolls made with any cheat on stay off the town's feed unless you turn on "Tell the town".</p>

            <h4 className="admh" id="admrng-luck">My luck <small className="wk-muted">(multiplies every roll, drops too)</small></h4>
            <Chips labelledBy="admrng-luck" value={c?.luck ?? 1} onChange={(v) => rng('luck', { n: v })}
                options={LUCK.map((v) => ({ value: v, label: v === 1 ? 'Normal' : luckLabel(v) }))} />
            <div className="admpow">
                <span className="admpow__t" id="admrng-fast"><b>Fast rolls</b><small>A roll every quarter second instead of every couple of seconds (works with Auto)</small></span>
                <Switch on={!!c?.fast} labelledBy="admrng-fast" onChange={(v) => rng('fast', { on: v })} />
            </div>
            <div className="admpow">
                <span className="admpow__t" id="admrng-loud"><b>Tell the town</b><small>Cheated rare rolls show in everyone's feed like real ones</small></span>
                <Switch on={!!c?.loud} labelledBy="admrng-loud" onChange={(v) => rng('loud', { on: v })} />
            </div>
            <h4 className="admh">Rig my next roll {c?.rig && <Tag tone="berry">waiting</Tag>}</h4>
            <div className="admline">
                <AuraPick value={rig} onChange={setRig} label="Aura for the next roll" />
                <Button tone="grape" icon="star" onClick={() => rng('rig', { id: rig })}>Rig it</Button>
                {c?.rig && <Button tone="paper" onClick={() => rng('rig', { id: '' })}>Cancel</Button>}
            </div>
            <p className="wk-muted">The next roll lands on that aura, with its full cutscene. Roll at the shrine to see it.</p>
            {on && <div className="admline"><Button tone="paper" icon="reset" onClick={() => rng('off')}>All my RNG cheats off</Button></div>}

            <h4 className="admh" id="admrng-biome">Weather over the shrine <small className="wk-muted">(everyone, for 5 minutes)</small></h4>
            <Chips<BiomeId | ''> labelledBy="admrng-biome" value={biome?.b ?? ''} onChange={(b) => { if (b) adminAct('biome', { b }); }}
                options={BIOME_IDS.map((b) => ({ value: b, label: BIOMES[b].name, title: BIOMES[b].line }))} />

            <h4 className="admh">Gifts <small className="wk-muted">(to {whom}; saved like real rolls)</small></h4>
            <div className="admline">
                <input className="wk-input" maxLength={16} placeholder="Username (blank = me)" value={u} onChange={(e) => { setU(e.currentTarget.value); setSure(false); }} aria-label="Username for gifts" autoComplete="off" />
            </div>
            <form className="admline" onSubmit={(e) => {
                e.preventDefault();
                const k = Math.trunc(Number(n));
                if (!Number.isFinite(k) || k < 1) { toast('Type how many'); return; }
                rng('aura', { id: give, n: k, ...to });
            }}>
                <AuraPick value={give} onChange={setGive} label="Aura to give" />
                <input className="wk-input admnum" inputMode="numeric" value={n} onChange={(e) => setN(e.currentTarget.value.replace(/[^\d]/g, '').slice(0, 7))} aria-label="How many" />
                <Button type="submit" tone="leaf" icon="plus">Give aura</Button>
            </form>
            <div className="admchips">
                <Button size="sm" tone="grape" onClick={() => rng('auras', to)}>Every aura</Button>
                <Button size="sm" tone="sun" onClick={() => rng('potions', { id: 'all', n: MAX_POTIONS, ...to })}>Fill the potion bag</Button>
                {POTION_IDS.map((id) => <Button key={id} size="sm" tone="paper" onClick={() => rng('potions', { id, n: 10, ...to })} title={POTIONS[id].line}>10 {POTIONS[id].name}</Button>)}
                <Button size="sm" tone="sky" onClick={() => rng('charms', to)}>Every charm</Button>
                <Button size="sm" tone="tang" onClick={() => rng('drops', to)}>Every RNG drop</Button>
            </div>
            <div className="admline">
                {sure ? <>
                    <Button tone="berry" onClick={() => { setSure(false); rng('reset', to); }}>Yes, wipe {who ? `${who}'s` : 'my'} rolling</Button>
                    <Button tone="paper" onClick={() => setSure(false)}>No</Button>
                </> : <Button tone="berry" icon="trash" onClick={() => setSure(true)}>Reset {who ? `${who}'s` : 'my'} Wobble RNG</Button>}
            </div>
        </Panel>
    );
}
