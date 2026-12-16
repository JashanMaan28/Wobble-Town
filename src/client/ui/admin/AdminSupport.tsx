// The admin panel's Supporters tab. Ko-fi isn't connected yet, so this is where a gift is recorded by hand: who it's
// for, how much, one-time or Festival Star months, and who gifted it (or a kind stranger). The town hears about it the
// moment it's saved, the person gets their rank and a thank-you, and the New Server Fund moves. A mistake can be taken
// back from the list. The fund's goal is set here too.

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { FUND_TITLE, RANK_DEFS, STAR_DAYS, fmtCents, rankFor } from '../../../shared/support';
import { Button, Icon, Panel, Seg, Spinner, Switch, Tag, cx } from '../kit';
import { adminAct, adminStore, loadSupport } from './admin';

const ago = (t: number) => { const mn = Math.round(Math.max(0, Date.now() - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : mn < 1440 ? `${Math.round(mn / 60)} h ago` : `${Math.round(mn / 1440)} d ago`; };
/** "5", "4.50" or "$5" typed: cents, or NaN */
const toCents = (s: string): number => { const v = Number(s.replace(/[$,\s]/g, '')); return Number.isFinite(v) ? Math.round(v * 100) : NaN; };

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
    const [goal, setGoal] = useState('');
    const [sureReset, setSureReset] = useState(false);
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
    const f = sup.fund, pct = f.goal ? Math.min(100, Math.floor((f.raised / f.goal) * 100)) : 0;
    const rankHint = kind === 'once' && okAmt ? `A total of ${fmtCents(cents)} on its own is ${rankFor(cents) ? RANK_DEFS[rankFor(cents)!].name : 'not a rank yet'} (it adds to what they gave before)` : kind === 'month' ? `Festival Star for ${STAR_DAYS} days a month, and it counts toward their permanent rank` : '';
    return (
        <div className="admcc admsup">
            <div className="admgrid">
                <Panel ribbon="Record a gift" icon="handHeart" tone="berry" className="admsec">
                    <p className="wk-muted">Ko-fi isn't connected yet, so record each gift here. The town sees it straight away (amounts are never shown to players).</p>
                    <form className="admsup__form" onSubmit={save}>
                        <label className="wt-field"><span className="wt-field__label">Username <small>who it's for · blank = the fund only</small></span>
                            <input id="admSupU" className="wk-input" maxLength={16} value={u} onChange={(e) => setU(e.currentTarget.value)} placeholder="username" autoComplete="off" /></label>
                        <div className="admsup__row">
                            <label className="wt-field"><span className="wt-field__label">Amount (USD)</span>
                                <input id="admSupAmt" className={cx('wk-input', !okAmt && amt && 'is-bad')} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.currentTarget.value)} /></label>
                            <div className="wt-field"><span className="wt-field__label">Kind</span>
                                <Seg label="Kind" value={kind} onChange={setKind} options={[{ value: 'once', label: 'One-time' }, { value: 'month', label: 'Festival Star' }]} /></div>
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
                        <label className="wt-field"><span className="wt-field__label">Note <small>only admins see it (the Ko-fi name, say)</small></span>
                            <input className="wk-input" maxLength={200} value={note} onChange={(e) => setNote(e.currentTarget.value)} /></label>
                        <Button type="submit" id="admSupGo" tone="berry" icon="handHeart" disabled={!okAmt || (kind === 'month' && !u.trim())}>
                            Record {okAmt ? fmtCents(cents) : ''}{kind === 'month' ? ' · Festival Star' : ''}
                        </Button>
                    </form>
                </Panel>
                <Panel ribbon={FUND_TITLE} icon="server" tone="sun" className="admsec" right={<Tag>{sup.supporters} {sup.supporters === 1 ? 'supporter' : 'supporters'}</Tag>}>
                    <div className="admsup__fund">
                        <b>{fmtCents(f.raised)}</b><span>of {fmtCents(f.goal)} · {pct}% · {f.backers} {f.backers === 1 ? 'backer' : 'backers'}</span>
                        <div className="sp-mini"><i style={{ width: `${pct}%` }} /></div>
                    </div>
                    <form className="admsup__row" onSubmit={(e) => { e.preventDefault(); const c = toCents(goal); if (c >= 100) { adminAct('sup', { k: 'goal', goal: c }); setGoal(''); } }}>
                        <label className="wt-field"><span className="wt-field__label">New goal (USD)</span>
                            <input className="wk-input" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.currentTarget.value)} placeholder={String(f.goal / 100)} /></label>
                        <Button type="submit" tone="sun" icon="target" disabled={!(toCents(goal) >= 100)}>Set goal</Button>
                    </form>
                    <div className="admb">
                        {sureReset ? <>
                            <Button size="sm" tone="berry" onClick={() => { adminAct('sup', { k: 'goal', reset: true }); setSureReset(false); }}>Yes, start from $0</Button>
                            <Button size="sm" tone="paper" onClick={() => setSureReset(false)}>No</Button>
                        </> : <Button size="sm" tone="paper" icon="reset" onClick={() => setSureReset(true)}>Start the fund again</Button>}
                    </div>
                    <p className="wk-muted">Starting again keeps everyone's ranks; only the fund's total goes back to $0.</p>
                </Panel>
            </div>
            <Panel ribbon="Recent gifts" icon="gift" tone="grape" className="admsec" right={<Tag>{sup.log.length}</Tag>}>
                <div id="admSupLog">
                    {sup.log.length ? sup.log.map((l) => (
                        <div key={l.id} className="admrow wk-card wk-card--static">
                            <div className="admn">
                                <b>{fmtCents(l.cents)} {l.kind === 'month' ? `· Festival Star ×${l.months}` : ''} → {l.u ? `@${l.u}` : 'the fund'}</b>
                                <span>{l.from ? `gifted by @${l.from}${l.anon ? ' (as a kind stranger)' : ''} · ` : l.anon ? 'a kind stranger · ' : ''}{l.src === 'kofi' ? 'Ko-fi' : 'by an admin'} · {ago(l.at)}{l.note ? ` · ${l.note}` : ''}</span>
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
        </div>
    );
}
