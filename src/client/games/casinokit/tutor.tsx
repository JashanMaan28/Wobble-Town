// The dealer's tutorial on screen, the same at every casino table: the "Teach me" button with the vote's tally, and
// the lesson's panel (the step's title and words, step n of N, a bar for the time left, Back / Next / Stop with the
// votes when there are several people). The game's HUD places them; the logic is in tutorial.ts.

import { useEffect, useReducer, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Button } from '../../ui/kit/Button';
import { Timer } from './ui';
import type { TutView, TutVote } from './tutorial';
import './tutorial.css';

/** the class a HUD control gets while the lesson talks about it (it has data-tut="name") */
const HI = 'cz-tut-hi';

/** light up the controls with data-tut="name" while this step shows (they may come and go, so look again now and then) */
function useHighlight(name: string | undefined): void {
    useEffect(() => {
        if (!name || typeof document === 'undefined') return;
        const sel = `[data-tut~="${name}"]`;
        const lit = new Set<Element>();
        const look = () => {
            for (const el of document.querySelectorAll(sel)) { if (!lit.has(el)) { el.classList.add(HI); lit.add(el); } }
        };
        look();
        const t = setInterval(look, 400);
        return () => { clearInterval(t); for (const el of lit) el.classList.remove(HI); };
    }, [name]);
}

/**
 * "Teach me": a vote for the dealer's tutorial (press again to take it back), with how many want it when others are
 * seated. `due` says when a passed vote starts ("after this hand").
 */
export function TeachMe({ v, onVote, due, className }: { v: TutView; onVote: (v: TutVote) => void; due: string; className?: string }) {
    if (!v.seated || v.on) return null;
    const many = v.people > 1;
    return (
        <div className={'cz-teach' + (className ? ' ' + className : '')}>
            <Button size="sm" tone={v.iWant || v.due ? 'sun' : 'plate'} icon="help" keyHint={v.due ? undefined : 'T'} on={v.iWant} disabled={v.due}
                aria-pressed={v.iWant} title="Ask the dealer to show you how to play" data-tut="teach" onClick={() => onVote('want')}>
                {v.due ? 'Lesson soon' : 'Teach me'}
            </Button>
            {v.due
                ? <span className="cz-teach__tally wk-plate wk-plate--pill">The dealer will teach you {due}</span>
                : many && v.want > 0 && <span className="cz-teach__tally wk-plate wk-plate--pill">Tutorial: {v.want} of {v.people} want it</span>}
        </div>
    );
}

/** the time left on the step, as a bar */
function StepBar({ dl, len, now }: { dl: number; len: number; now: () => number }) {
    const [, tick] = useReducer((x: number) => x + 1, 0);
    useEffect(() => {
        const t = setInterval(tick, 200);
        return () => clearInterval(t);
    }, [dl]);
    const left = Math.max(0, (dl - now()) / 1000);
    return <Timer left={left} total={Math.max(1, len / 1000)} />;
}

/**
 * The lesson's panel. `who` is the dealer's name; `now` the game's clock (the same one as the steps' times);
 * `children` go in the bottom row (a game may keep its Stand up there).
 */
export function TutorPanel({ v, now, onVote, who, className, children }: {
    v: TutView; now: () => number; onVote: (v: TutVote) => void; who: string; className?: string; children?: ReactNode;
}) {
    const touch = useStore(hudStore, (s) => s.touch);
    useHighlight(v.on ? v.step?.hi : undefined);
    const S = v.step;
    if (!v.on || !S) return null;
    const many = v.people > 1, last = v.i + 1 >= v.total;
    return (
        <section className={'cz-tut cz-plate wk-plate' + (className ? ' ' + className : '')} aria-label={`${who}'s tutorial`} aria-live="polite">
            <div className="cz-tut__head">
                <span className="wk-label">{who}'s tutorial</span>
                <span className="cz-tut__n">Step {v.i + 1} of {v.total}</span>
            </div>
            <h3 key={`${v.n}:${v.i}`} className="cz-tut__t">{S.t}</h3>
            <p className="cz-tut__p">{S.p}</p>
            {!touch && S.keys && S.keys.length > 0 && (
                <div className="cz-tut__keys">
                    {S.keys.map(([k, what]) => <span key={k + what} className="cz-tut__key"><kbd className="wk-key wk-key--sm">{k}</kbd>{what}</span>)}
                </div>
            )}
            <div className="cz-tut__bar"><StepBar dl={v.dl} len={v.len} now={now} /></div>
            <div className="cz-tut__btns">
                {v.seated ? <>
                    {!many && v.i > 0 && <Button size="sm" tone="plate" icon="caretLeft" onClick={() => onVote('back')}>Back</Button>}
                    <Button size="sm" tone="sun" icon="caretRight" keyHint="N" on={v.iNext} aria-pressed={many ? v.iNext : undefined} onClick={() => onVote('next')}>
                        {last ? 'Done' : 'Next'}{many ? ` ${v.next}/${v.people}` : ''}
                    </Button>
                    <Button size="sm" tone={v.iStop ? 'berry' : 'plate'} icon="close" on={v.iStop} aria-pressed={many ? v.iStop : undefined} onClick={() => onVote('stop')}>
                        Stop{many ? ` ${v.stop}/${v.people}` : ''}
                    </Button>
                </> : <span className="cz-tut__watch">The dealer is teaching the table</span>}
                {children}
            </div>
            {v.seated && many && <div className="cz-tut__note">Next and Stop go when more than half of the table votes</div>}
        </section>
    );
}
