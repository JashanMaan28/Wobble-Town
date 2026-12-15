// The admin Powers tab's casino rigs: decide the next round at a table the server deals (src/server/tables.ts rig()).
// Roulette's next number, how blackjack's next deal goes, and who wins the next Hold'em hand. Each is used up by the
// round it decides; the World says what will happen (or why not) in the panel's note.

import { useEffect, useState } from 'react';
import { GAMES } from '../../../shared/games';
import { TABLE_GAMES, type TableGame } from '../../../shared/casino/bank';
import { BINS, RISKS, RISK_NAMES, ROWS } from '../../../shared/casino/plinko';
import { PAY3, SLOT_RIGS, SYM_NAMES, type SlotRig } from '../../../shared/casino/slots';
import { useApp } from '../app';
import { Button, Panel, Tag } from '../kit';
import { adminAct } from './admin';

const rig = (g: TableGame, args: Record<string, string | number | boolean>): void => adminAct('casino', { g, ...args });
/** roulette's reds (the rest of 1..36 are black, 0 is green) */
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const colourOf = (n: number): string => n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black';

function useTick(ms: number): void {
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

/** a player at the table */
function Who({ ids, value, onChange, label }: { ids: string[]; value: string; onChange: (id: string) => void; label: string }) {
    const { net } = useApp();
    return (
        <select className="wk-input admsel" value={value} onChange={(e) => onChange(e.currentTarget.value)} aria-label={label}>
            {ids.map((id) => <option key={id} value={id}>{net.nameOf(id)}</option>)}
        </select>
    );
}

function Table({ g, ids }: { g: TableGame; ids: string[] }) {
    const [n, setN] = useState(17);
    const [who, setWho] = useState('');
    const pick = ids.includes(who) ? who : ids[0] ?? '';
    const none = !ids.length;
    return (
        <div className="admrow wk-card wk-card--static">
            <div className="admn">
                <b>{GAMES[g].name}</b>
                <span>{none ? 'Nobody at the table' : `${ids.length} player${ids.length === 1 ? '' : 's'}`}</span>
            </div>
            <div className="admline">
                {g === 'roulette' && <>
                    <select className="wk-input admsel" value={n} onChange={(e) => setN(Number(e.currentTarget.value))} aria-label="Winning number">
                        {Array.from({ length: 37 }, (_, k) => <option key={k} value={k}>{k} {colourOf(k)}</option>)}
                    </select>
                    <Button size="sm" tone="grape" disabled={none} onClick={() => rig(g, { n })}>Land the next spin on it</Button>
                </>}
                {g === 'blackjack' && <>
                    <Button size="sm" tone="leaf" disabled={none} onClick={() => rig(g, { dealer: 'bust' })}>Dealer busts</Button>
                    <Button size="sm" tone="berry" disabled={none} onClick={() => rig(g, { dealer: 'blackjack' })}>Dealer gets blackjack</Button>
                    {!none && <Who ids={ids} value={pick} onChange={setWho} label="Player to deal blackjack" />}
                    <Button size="sm" tone="grape" disabled={none} onClick={() => rig(g, { bj: pick })}>Deal them blackjack</Button>
                </>}
                {g === 'poker' && <>
                    {!none && <Who ids={ids} value={pick} onChange={setWho} label="Player to win" />}
                    <Button size="sm" tone="grape" disabled={none} onClick={() => rig(g, { win: pick })}>They win the next hand</Button>
                </>}
                <Button size="sm" tone="paper" disabled={none} onClick={() => rig(g, { clear: true })}>Un-rig</Button>
            </div>
        </div>
    );
}

/** slots and Plinko: rolled by the Worker per account, so a rig is for a player by username and lasts n plays */
function Machines() {
    const [u, setU] = useState('');
    const [sym, setSym] = useState<SlotRig>('wobble');
    const [bin, setBin] = useState(0);
    const [n, setN] = useState('1');
    const who = u.trim();
    const count = () => { const k = Math.trunc(Number(n)); return Number.isFinite(k) && k >= 1 ? k : 1; };
    const go = (g: 'slots' | 'plinko', args: Record<string, string | number | boolean>) => adminAct('casino', { g, ...(who ? { u: who } : {}), ...args });
    return (
        <div className="admrow wk-card wk-card--static">
            <div className="admn">
                <b>Slots and Plinko</b>
                <span>For one player (blank = me), their next spins or balls at any machine</span>
            </div>
            <div className="admline">
                <input className="wk-input" maxLength={16} placeholder="Username (blank = me)" value={u} onChange={(e) => setU(e.currentTarget.value)} aria-label="Username to rig" autoComplete="off" />
                <label>How many <input className="wk-input admnum" inputMode="numeric" value={n} onChange={(e) => setN(e.currentTarget.value.replace(/[^\d]/g, '').slice(0, 4))} aria-label="How many spins or balls" /></label>
            </div>
            <div className="admline">
                <select className="wk-input admsel" value={sym} onChange={(e) => setSym(e.currentTarget.value as SlotRig)} aria-label="Slot outcome">
                    {SLOT_RIGS.map((s) => <option key={s} value={s}>{s === 'lose' ? 'Lose (pays nothing)' : `Three ${SYM_NAMES[s]} · ×${PAY3[s].toLocaleString('en-US')}`}</option>)}
                </select>
                <Button size="sm" tone="grape" onClick={() => go('slots', { sym, n: count() })}>Rig slots</Button>
                <Button size="sm" tone="paper" onClick={() => go('slots', { clear: true })}>Un-rig</Button>
            </div>
            <div className="admline">
                <select className="wk-input admsel" value={bin} onChange={(e) => setBin(Number(e.currentTarget.value))} aria-label="Plinko bin">
                    {Array.from({ length: ROWS + 1 }, (_, k) => <option key={k} value={k}>Bin {k} · {RISKS.map((r) => `${RISK_NAMES[r]} ×${BINS[r][k]}`).join(' · ')}</option>)}
                </select>
                <Button size="sm" tone="grape" onClick={() => go('plinko', { bin, n: count() })}>Rig Plinko</Button>
                <Button size="sm" tone="paper" onClick={() => go('plinko', { clear: true })}>Un-rig</Button>
            </div>
        </div>
    );
}

export function AdminCasino() {
    const { net } = useApp();
    useTick(1000);
    const rooms = net.rooms.list;
    const open = rooms.filter((r) => (TABLE_GAMES as readonly string[]).includes(r.g)).length;
    return (
        <Panel ribbon="Casino" icon="coins" tone="sun" className="admsec admsec--wide" right={open ? <Tag>{open} open</Tag> : undefined}>
            <p className="wk-muted">Decide what happens next at the casino. A table rig is used up by the round it decides; a machine rig by the spins or balls you set. Only the result shows, and real credits move with it like any other play.</p>
            {TABLE_GAMES.map((g) => {
                const room = rooms.find((r) => r.g === g);
                return <Table key={g} g={g} ids={room?.members ?? []} />;
            })}
            <Machines />
        </Panel>
    );
}
