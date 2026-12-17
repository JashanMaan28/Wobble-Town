// Jobs around town (state/jobs.ts): the job board (three jobs, what each pays, shifts left today) and the tracker
// shown while working (the next stop, how far it is, the stops done, Quit). A finished shift flashes what it paid.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import type { IconName } from '../../icons';
import { ui } from '../store';
import { JOBS, JOB_IDS, JOB_SHIFTS_DAY, jobChips, type JobId } from '../../../shared/jobs';
import { closeJobBoard, distToStop, jobStore, quitJob, startJob } from '../../state/jobs';
import { creditStore, fmtC } from '../../state/credits';
import { accountStore } from '../../state/account';
import './jobs.css';

export { openJobBoard } from '../../state/jobs';

function JobCard({ j, busy, onStart }: { j: JobId; busy: boolean; onStart: () => void }) {
    const d = JOBS[j];
    return (
        <article className="jb-card" style={{ '--jb-c': d.color } as React.CSSProperties}>
            <span className="jb-card__ico"><Icon name={d.icon as IconName} /></span>
            <div className="jb-card__txt">
                <h3>{d.title}</h3>
                <p>{d.blurb}</p>
                <span className="jb-card__meta">{d.stops} stops</span>
            </div>
            <div className="jb-card__pay">
                <b className="jb-chip">GC {jobChips(j)}</b>
                <span className="jb-xp">+{d.xp} Pass XP</span>
            </div>
            <Button tone="leaf" disabled={busy} onClick={onStart}>Start shift</Button>
        </article>
    );
}

export function JobBoard() {
    const open = useStore(jobStore, (s) => s.board);
    const shift = useStore(jobStore, (s) => s.shift);
    const left = useStore(jobStore, (s) => s.left);
    const cents = useStore(creditStore, (s) => s.cents);
    const signed = useStore(accountStore, (s) => !!s.acct);
    useEffect(() => {
        if (!open) return;
        const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeJobBoard(); } };
        window.addEventListener('keydown', k, true);
        return () => window.removeEventListener('keydown', k, true);
    }, [open]);
    if (!open) return null;
    return (
        <div className="wk wk-dialog jb-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeJobBoard(); }}>
            <div className="jb" role="dialog" aria-modal="true" aria-label="Job board">
                <header className="jb__head">
                    <div>
                        <span className="jb__kicker"><Icon name="coins" /> Earn Gold Chips</span>
                        <h2>Job Board</h2>
                    </div>
                    <Button size="sm" square tone="paper" onClick={closeJobBoard} aria-label="Close" title="Close (Esc)"><Icon name="close" /></Button>
                </header>
                <p className="jb__lead">Work a shift around town for Gold Chips, the casino's money, and Wobble Pass XP. Walk (or drive) to each glowing beam in turn.</p>
                <div className="jb__bar">
                    <span className="jb__bal"><span className="jb-coin" aria-hidden="true" />{fmtC(cents, { short: true })}</span>
                    <span className="jb__left">{left === null ? `${JOB_SHIFTS_DAY} shifts a day` : `${left} of ${JOB_SHIFTS_DAY} shifts left today`}</span>
                </div>
                {!signed
                    ? <div className="jb__guest"><p>Jobs pay into your account. Make one (it's free) and come back.</p><Button tone="leaf" onClick={() => { closeJobBoard(); ui.openMenu('account'); }}>Make an account</Button></div>
                    : <div className="jb__list">{JOB_IDS.map((j) => <JobCard key={j} j={j} busy={left === 0} onStart={() => startJob(j)} />)}</div>}
                {shift && <p className="jb__note">Starting a new shift ends the one you're on ({JOBS[shift.j].title}).</p>}
            </div>
        </div>
    );
}

/** the tracker while working, and the flash when a shift pays */
export function JobTracker() {
    const shift = useStore(jobStore, (s) => s.shift);
    const paid = useStore(jobStore, (s) => s.paid);
    const [dist, setDist] = useState<number | null>(null);
    const [flash, setFlash] = useState<typeof paid>(null);
    useEffect(() => {
        if (!shift) { setDist(null); return; }
        const t = setInterval(() => setDist(distToStop()), 250);
        return () => clearInterval(t);
    }, [shift]);
    useEffect(() => {
        if (!paid) return;
        setFlash(paid);
        const t = setTimeout(() => setFlash(null), 4200);
        return () => clearTimeout(t);
    }, [paid?.n]); // eslint-disable-line react-hooks/exhaustive-deps
    if (flash && !shift) {
        const d = JOBS[flash.j];
        return (
            <div className="jt jt--paid" role="status" style={{ '--jb-c': d.color } as React.CSSProperties}>
                <span className="jt__ico"><Icon name="check" /></span>
                <div className="jt__txt"><b>Shift done!</b><span>{d.title}</span></div>
                <b className="jb-chip jb-chip--big">+{fmtC(flash.chips, { short: true })}</b>
                <span className="jb-xp">+{flash.xp} XP</span>
            </div>
        );
    }
    if (!shift || shift.i >= shift.stops.length) return null;
    const d = JOBS[shift.j], stop = shift.stops[shift.i]!;
    const what = shift.j === 'courier' && stop.name ? `${d.verb} to ${stop.name}` : d.verb;
    return (
        <div className="jt" role="status" style={{ '--jb-c': d.color } as React.CSSProperties}>
            <span className="jt__ico"><Icon name={d.icon as IconName} /></span>
            <div className="jt__txt">
                <b>{what}</b>
                <span>{d.title} · stop {shift.i + 1} of {shift.stops.length}{dist !== null ? ` · ${dist < 1 ? 'here!' : `${Math.round(dist)} m`}` : ''}</span>
                <span className="jt__dots" aria-hidden="true">{shift.stops.map((_, i) => <i key={i} className={i < shift.i ? 'is-done' : i === shift.i ? 'is-now' : ''} />)}</span>
            </div>
            <span className="jb-chip">GC {jobChips(shift.j)}</span>
            <Button size="sm" tone="paper" onClick={quitJob}>Quit</Button>
        </div>
    );
}
