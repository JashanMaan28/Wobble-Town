// The admin panel's Supporters tab. Donations are cash, in person: players make tickets and pick one of the times
// I'm free. Here I see every ticket waiting (soonest first) and mark one paid once I have the cash, which gives the
// rank, sends a thank-you, tells the town and moves the New Server Fund, just like any other gift. I also say when
// and where I'm free, record cash by hand for anything without a ticket, take a record back, and set the fund's goal.

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { GAMES } from '../../../shared/games';
import { supportStore } from '../../state/support';
import { LEVEL_NAMES, LOCKABLE, needFor, type SupLevel } from '../../../shared/support';
import { FUND_TITLE, RANK_DEFS, STAR_DAYS, fmtCents, rankFor, slotWhen, type AdminTicket, type FundView, type MeetSlot } from '../../../shared/support';
import { Button, Icon, Panel, Seg, Spinner, Switch, Tag, cx } from '../kit';
import { adminAct, adminStore, loadSupport } from './admin';

const ago = (t: number) => { const mn = Math.round(Math.max(0, Date.now() - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : mn < 1440 ? `${Math.round(mn / 60)} h ago` : `${Math.round(mn / 1440)} d ago`; };
/** "5", "4.50" or "$5" typed: cents, or NaN */
const toCents = (s: string): number => { const v = Number(s.replace(/[$,\s]/g, '')); return Number.isFinite(v) ? Math.round(v * 100) : NaN; };

const pad = (n: number) => String(n).padStart(2, '0');
/** today as YYYY-MM-DD, here */
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** a ticket waiting, with what an admin can do to it */
function TicketRow({ t }: { t: AdminTicket }) {
    const [no, setNo] = useState(false);
    const [why, setWhy] = useState('');
    const [sure, setSure] = useState(false);
    const open = t.status === 'open';
    const late = open && t.slot && t.slot.end <= Date.now();
    return (
        <div className={cx('admrow wk-card wk-card--static admtk', !open && 'is-closed')} data-ticket={t.id}>
            <div className="admn">
                <b>#{t.id} · {fmtCents(t.cents)} · {t.tier === 'star' ? `MVP+ ×${t.months}` : RANK_DEFS[t.tier].name} · @{t.u}{t.for ? ` → @${t.for}${t.anon ? ' (kind stranger)' : ''}` : ''}</b>
                <span>
                    {open ? (t.slot ? <>{late && <em className="admtk__late">Time passed · </em>}{slotWhen(t.slot)} · {t.slot.place}</> : <em>No time picked</em>)
                        : t.status === 'done' ? `Paid ${ago(t.closed)}` : `Cancelled ${ago(t.closed)}: ${t.why}`}
                    {' · '}made {ago(t.at)}
                </span>
                {t.note && <span className="admtk__note">“{t.note}”</span>}
            </div>
            {open && (
                <div className="admb">
                    {no ? <>
                        <input className="wk-input admtk__why" maxLength={200} placeholder="Why? (they see this)" value={why} onChange={(e) => setWhy(e.currentTarget.value)} />
                        <Button size="sm" tone="berry" onClick={() => { adminAct('sup', { k: 'tno', id: t.id, why: why.trim() }); setNo(false); }}>Cancel ticket</Button>
                        <Button size="sm" tone="paper" onClick={() => setNo(false)}>Back</Button>
                    </> : sure ? <>
                        <Button size="sm" tone="leaf" icon="check" onClick={() => { adminAct('sup', { k: 'tdone', id: t.id }); setSure(false); }}>Yes, I have {fmtCents(t.cents)}</Button>
                        <Button size="sm" tone="paper" onClick={() => setSure(false)}>Not yet</Button>
                    </> : <>
                        <Button size="sm" tone="leaf" icon="check" onClick={() => setSure(true)}>Mark paid</Button>
                        <Button size="sm" tone="paper" icon="close" onClick={() => setNo(true)}>Decline</Button>
                    </>}
                </div>
            )}
        </div>
    );
}

/** the games locked to a rank: one row a game, with the rank it needs (Everyone = open) */
function GameLocksPanel() {
    const locks = useStore(supportStore, (s) => s.locks);
    const busy = useStore(adminStore, (s) => s.busy);
    const n = LOCKABLE.filter((g) => needFor(locks, g) > 0).length;
    return (
        <Panel ribbon="Supporter games" icon="lock" tone="grape" className="admsec" right={<Tag>{n} locked</Tag>}>
            <p className="wk-muted">Lock a game to a rank: only that rank and up can play it, online or solo. Everyone else sees what it needs and how to get it.</p>
            <div className="admlocks">
                {LOCKABLE.map((g) => {
                    const lv = needFor(locks, g);
                    return (
                        <label key={g} className={cx('admlock', lv > 0 && 'is-on')}>
                            <span>{lv > 0 && <Icon name="lock" />}{GAMES[g].name}</span>
                            <select className="wk-input" value={lv} disabled={busy} onChange={(e) => adminAct('sup', { k: 'lock', g, lv: Number(e.currentTarget.value) })}>
                                {([0, 1, 2, 3, 4] as SupLevel[]).map((v) => <option key={v} value={v}>{v ? `${LEVEL_NAMES[v]}${v < 4 ? ' and up' : ''}` : 'Everyone'}</option>)}
                            </select>
                        </label>
                    );
                })}
            </div>
        </Panel>
    );
}

/** the times I said I'm free, and a form to add one */
function FreeTimes({ slots, waiting }: { slots: MeetSlot[]; waiting: AdminTicket[] }) {
    const [day, setDay] = useState(today());
    const [from, setFrom] = useState('12:00');
    const [to, setTo] = useState('12:30');
    const [place, setPlace] = useState('');
    const [note, setNote] = useState('');
    const end = new Date(`${day}T${to}:00`).getTime();
    const bad = !day || !from || !to || to <= from || !place.trim() || !(end > Date.now());
    const add = (e: FormEvent) => {
        e.preventDefault();
        if (bad) return;
        adminAct('sup', { k: 'slotadd', day, from, to, place: place.trim(), note: note.trim(), end });
        setNote('');
    };
    return (
        <Panel ribbon="When I'm free" icon="calendar" tone="sky" className="admsec" right={<Tag>{slots.length}</Tag>}>
            <p className="wk-muted">Players pick one of these on their ticket. Times go away by themselves once they're over.</p>
            <form className="admsup__form" onSubmit={add}>
                <div className="admsup__row">
                    <label className="wt-field"><span className="wt-field__label">Day</span><input className="wk-input" type="date" value={day} min={today()} onChange={(e) => setDay(e.currentTarget.value)} /></label>
                    <label className="wt-field"><span className="wt-field__label">From</span><input className="wk-input" type="time" value={from} onChange={(e) => setFrom(e.currentTarget.value)} /></label>
                    <label className="wt-field"><span className="wt-field__label">To</span><input className="wk-input" type="time" value={to} onChange={(e) => setTo(e.currentTarget.value)} /></label>
                </div>
                <label className="wt-field"><span className="wt-field__label">Where</span><input className="wk-input" maxLength={60} placeholder="e.g. The library, by the front desk" value={place} onChange={(e) => setPlace(e.currentTarget.value)} /></label>
                <label className="wt-field"><span className="wt-field__label">Note <small>optional, players see it</small></span><input className="wk-input" maxLength={120} placeholder="e.g. Lunch break" value={note} onChange={(e) => setNote(e.currentTarget.value)} /></label>
                <Button type="submit" tone="sky" icon="plus" disabled={bad}>{to <= from ? 'The end comes after the start' : !(end > Date.now()) ? 'That time has passed' : 'Add this time'}</Button>
            </form>
            <div className="admsup__slots">
                {slots.length ? slots.map((x) => {
                    const n = waiting.filter((t) => t.slot?.id === x.id).length;
                    return (
                        <div key={x.id} className="admrow wk-card wk-card--static">
                            <div className="admn"><b>{slotWhen(x)}</b><span>{x.place}{x.note ? ` · ${x.note}` : ''} · {n} {n === 1 ? 'ticket' : 'tickets'}</span></div>
                            <div className="admb"><Button size="sm" tone="paper" icon="trash" onClick={() => adminAct('sup', { k: 'slotdel', id: x.id })}>Remove</Button></div>
                        </div>
                    );
                }) : <div className="admnone">No times yet. Add when you're free so players can pick one</div>}
            </div>
        </Panel>
    );
}

/** quick picks for the goal (USD) */
const GOAL_PICKS = [100, 250, 500, 1000] as const;

/**
 * The New Server Fund's goal: what's raised so far, the goal (the box starts on it, ready to change), a few quick picks,
 * and starting the fund again from $0. On the Supporters tab, and on the Events tab beside what the hologram shows.
 */
export function FundGoal({ fund, supporters }: { fund: FundView; supporters?: number }) {
    const [goal, setGoal] = useState(String(fund.goal / 100));
    const [sureReset, setSureReset] = useState(false);
    // the box follows the goal when it changes (saved here, or by the other admin), unless I'm typing a new one
    const [shown, setShown] = useState(fund.goal);
    if (shown !== fund.goal) { setShown(fund.goal); setGoal(String(fund.goal / 100)); }
    const c = toCents(goal), ok = c >= 100 && c <= 10_000_000, same = c === fund.goal;
    const pct = fund.goal ? Math.min(100, Math.floor((fund.raised / fund.goal) * 100)) : 0;
    const save = (cents: number) => { if (cents >= 100 && cents <= 10_000_000 && cents !== fund.goal) adminAct('sup', { k: 'goal', goal: cents }); };
    return (
        <Panel ribbon={`${FUND_TITLE} · goal`} icon="target" tone="sun" className="admsec admgoal" right={supporters !== undefined ? <Tag>{supporters} {supporters === 1 ? 'supporter' : 'supporters'}</Tag> : undefined}>
            <div className="admsup__fund">
                <b>{fmtCents(fund.raised)}</b><span>raised of a {fmtCents(fund.goal)} goal · {pct}% · {fund.backers} {fund.backers === 1 ? 'backer' : 'backers'}</span>
                <div className="sp-mini"><i style={{ width: `${pct}%` }} /></div>
            </div>
            <form className="admsup__row" onSubmit={(e) => { e.preventDefault(); save(c); }}>
                <label className="wt-field"><span className="wt-field__label">Goal (USD) <small>everyone sees it on the hologram and the banner</small></span>
                    <input id="admGoal" className={cx('wk-input', !ok && goal && 'is-bad')} inputMode="decimal" value={goal} onChange={(e) => setGoal(e.currentTarget.value)} /></label>
                <Button type="submit" id="admGoalGo" tone="sun" icon="target" disabled={!ok || same}>{same ? 'Saved' : `Make it ${ok ? fmtCents(c) : 'the goal'}`}</Button>
            </form>
            <div className="admsup__chips">
                {GOAL_PICKS.map((d) => (
                    <button key={d} type="button" className={cx('wk-btn wk-btn--sm wk-btn--paper', fund.goal === d * 100 && 'is-on')} onClick={() => { setGoal(String(d)); save(d * 100); }}>
                        {fmtCents(d * 100)}
                    </button>
                ))}
            </div>
            <div className="admb">
                {sureReset ? <>
                    <Button size="sm" tone="berry" onClick={() => { adminAct('sup', { k: 'goal', reset: true }); setSureReset(false); }}>Yes, start from $0</Button>
                    <Button size="sm" tone="paper" onClick={() => setSureReset(false)}>No</Button>
                </> : <Button size="sm" tone="paper" icon="reset" onClick={() => setSureReset(true)}>Start the fund again from $0</Button>}
            </div>
            <p className="wk-muted">Starting again keeps everyone's ranks; only the fund's total goes back to $0.</p>
        </Panel>
    );
}

export function AdminSupport() {
    const sup = useStore(adminStore, (s) => s.sup);
    const [u, setU] = useState('');
    const [amt, setAmt] = useState('5');
    const [kind, setKind] = useState<'once' | 'month'>('once');
    const [months, setMonths] = useState('1');
    const [gift, setGift] = useState(false);
    const [from, setFrom] = useState('');
    const [anon, setAnon] = useState(false);
    const [note, setNote] = useState('');
    const [sureUndo, setSureUndo] = useState(0);
    useEffect(() => { loadSupport(); }, []);
    if (!sup) return <div className="admnone"><Spinner /></div>;
    const cents = toCents(amt);
    const okAmt = cents >= 1 && cents <= 100_000;
    const save = (e: FormEvent) => {
        e.preventDefault();
        if (!okAmt || (kind === 'month' && !u.trim())) return;
        adminAct('sup', { k: 'add', u: u.trim(), c: cents, kind, months: Math.max(1, Math.min(12, Math.trunc(Number(months)) || 1)), from: gift ? from.trim() : '', anon: gift && anon, note: note.trim() });
        setNote('');
    };
    const f = sup.fund;
    const rankHint = kind === 'once' && okAmt ? `A total of ${fmtCents(cents)} on its own is ${rankFor(cents) ? RANK_DEFS[rankFor(cents)!].name : 'not a rank yet'} (it adds to what they gave before)` : kind === 'month' ? `MVP+ for ${STAR_DAYS} days a month, and it counts toward their permanent rank` : '';
    const waiting = sup.tickets.filter((t) => t.status === 'open'), closed = sup.tickets.filter((t) => t.status !== 'open');
    const due = waiting.reduce((n, t) => n + t.cents, 0);
    return (
        <div className="admcc admsup">
            <FundGoal fund={f} supporters={sup.supporters} />
            <Panel ribbon="Tickets" icon="idCard" tone="leaf" className="admsec" right={<Tag>{waiting.length} waiting · {fmtCents(due)}</Tag>}>
                <p className="wk-muted">Mark a ticket paid once you have the cash: they get their rank and a thank-you, the town hears, and the fund goes up. Soonest meeting first.</p>
                <div id="admTickets">
                    {waiting.length ? waiting.map((t) => <TicketRow key={t.id} t={t} />) : <div className="admnone">No tickets waiting</div>}
                </div>
                {closed.length > 0 && (
                    <details className="admsup__closed">
                        <summary>Closed tickets ({closed.length})</summary>
                        {closed.map((t) => <TicketRow key={t.id} t={t} />)}
                    </details>
                )}
            </Panel>
            <div className="admgrid">
                <FreeTimes slots={sup.slots} waiting={waiting} />
                <Panel ribbon="Record cash by hand" icon="handHeart" tone="berry" className="admsec">
                    <p className="wk-muted">For cash that came without a ticket. The town sees it straight away (amounts are never shown to players).</p>
                    <form className="admsup__form" onSubmit={save}>
                        <label className="wt-field"><span className="wt-field__label">Username <small>who it's for · blank = the fund only</small></span>
                            <input id="admSupU" className="wk-input" maxLength={16} value={u} onChange={(e) => setU(e.currentTarget.value)} placeholder="username" autoComplete="off" /></label>
                        <div className="admsup__row">
                            <label className="wt-field"><span className="wt-field__label">Amount (USD)</span>
                                <input id="admSupAmt" className={cx('wk-input', !okAmt && amt && 'is-bad')} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.currentTarget.value)} /></label>
                            <div className="wt-field"><span className="wt-field__label">Kind</span>
                                <Seg label="Kind" value={kind} onChange={setKind} options={[{ value: 'once', label: 'One-time' }, { value: 'month', label: 'MVP+' }]} /></div>
                            {kind === 'month' && <label className="wt-field"><span className="wt-field__label">Months</span>
                                <input className="wk-input" type="number" min={1} max={12} value={months} onChange={(e) => setMonths(e.currentTarget.value)} /></label>}
                        </div>
                        <div className="admsup__chips">
                            {(['sparkler', 'lantern', 'beacon', 'star'] as const).map((r) => (
                                <button key={r} type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => { setAmt(String(RANK_DEFS[r].cents / 100)); setKind(r === 'star' ? 'month' : 'once'); }}>
                                    {RANK_DEFS[r].name} {fmtCents(RANK_DEFS[r].cents)}{r === 'star' ? '/mo' : ''}
                                </button>
                            ))}
                        </div>
                        {rankHint && <p className="wk-muted admsup__hint">{rankHint}</p>}
                        <div className="admsup__gift">
                            <Switch on={gift} onChange={setGift} label="It's a gift" /><span>It's a gift from someone else</span>
                        </div>
                        {gift && (
                            <div className="admsup__row">
                                <label className="wt-field"><span className="wt-field__label">Gifted by <small>blank = unknown</small></span>
                                    <input className="wk-input" maxLength={16} value={from} onChange={(e) => setFrom(e.currentTarget.value)} placeholder="username" autoComplete="off" /></label>
                                <div className="admsup__gift"><Switch on={anon} onChange={setAnon} label="Kind stranger" /><span>Show as a kind stranger</span></div>
                            </div>
                        )}
                        <label className="wt-field"><span className="wt-field__label">Note <small>only admins see it</small></span>
                            <input className="wk-input" maxLength={200} value={note} onChange={(e) => setNote(e.currentTarget.value)} /></label>
                        <Button type="submit" id="admSupGo" tone="berry" icon="handHeart" disabled={!okAmt || (kind === 'month' && !u.trim())}>
                            Record {okAmt ? fmtCents(cents) : ''}{kind === 'month' ? ' · MVP+' : ''}
                        </Button>
                    </form>
                </Panel>
            </div>
            <div className="admgrid">
            <Panel ribbon="Recent gifts" icon="gift" tone="grape" className="admsec" right={<Tag>{sup.log.length}</Tag>}>
                <p className="wk-muted">Taking back a paid ticket's record puts the ticket back in the waiting list.</p>
                <div id="admSupLog">
                    {sup.log.length ? sup.log.map((l) => (
                        <div key={l.id} className="admrow wk-card wk-card--static">
                            <div className="admn">
                                <b>{fmtCents(l.cents)} {l.kind === 'month' ? `· MVP+ ×${l.months}` : ''} → {l.u ? `@${l.u}` : 'the fund'}</b>
                                <span>{l.from ? `gifted by @${l.from}${l.anon ? ' (as a kind stranger)' : ''} · ` : l.anon ? 'a kind stranger · ' : ''}{l.src === 'cash' ? 'cash ticket' : 'by hand'} · {ago(l.at)}{l.note ? ` · ${l.note}` : ''}</span>
                            </div>
                            <div className="admb">
                                {sureUndo === l.id ? <>
                                    <Button size="sm" tone="berry" onClick={() => { adminAct('sup', { k: 'undo', id: l.id }); setSureUndo(0); }}>Yes, take it back</Button>
                                    <Button size="sm" tone="paper" onClick={() => setSureUndo(0)}>No</Button>
                                </> : <Button size="sm" tone="paper" icon="trash" onClick={() => setSureUndo(l.id)}>Take back</Button>}
                            </div>
                        </div>
                    )) : <div className="admnone"><Icon name="handHeart" /> No gifts recorded yet</div>}
                </div>
            </Panel>
            <GameLocksPanel />
            </div>
        </div>
    );
}
