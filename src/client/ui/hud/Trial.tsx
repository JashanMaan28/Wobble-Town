// The Festival Dash HUD (town/trial): small and out of the middle of the screen.
//   by the arch      a little card under the clock: the race's name, your best, a tip (the E prompt starts it)
//   countdown        3, 2, 1 big in the middle, then GO
//   racing           the clock and gates passed in a cream ticket under the clock, your split at each gate, a
//                    marker over the next gate (or an arrow at the screen's edge pointing to it), Retry and Quit
//   finished         your time, a new best or how far off it you were, Race again and Done
// Nothing here is a modal: the town stays live and you can walk away at any time. Look: trial.css (Afterglow: dark glass, mint for the run).

import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { fmtDelta, fmtTime } from '../../town/trial/course';
import { trialControls, trialStore, type GateMarker } from '../../town/trial/store';
import { Icon, cx } from '../kit';
import { useKeyCap } from '../common/keys';
import './trial.css';

/** a HUD button that never takes the keyboard focus (Space on a focused button would press it again) */
function HudBtn({ id, tone, icon, label, keyCap, onPress }: { id: string; tone: 'tang' | 'paper'; icon: 'repeat' | 'close' | 'check'; label: string; keyCap: string; onPress: () => void }) {
    const touch = useStore(hudStore, (s) => s.touch);
    return (
        <button type="button" id={id} className={cx('wt-trial__btn', 'is-' + tone)} tabIndex={-1} data-sfx="off" aria-label={`${label} (${keyCap})`}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onPress(); }}
            onClick={(e) => { if (e.detail === 0) onPress(); }}>
            <Icon name={icon} tone="flat" />
            <span>{label}</span>
            {!touch && <kbd className="wk-key">{keyCap}</kbd>}
        </button>
    );
}

function Marker({ m }: { m: GateMarker }) {
    return (
        <div className={cx('wt-trial-mark', m.on ? 'is-on' : 'is-edge', m.finish && 'is-finish')} style={{ left: m.x, top: m.y }} aria-hidden="true">
            {!m.on && <span className="wt-trial-mark__arrow" style={{ rotate: `${m.ang}rad` }} />}
            {/* on screen the gate shows its own number: the chip only adds how far it is */}
            {!m.on && <span className="wt-trial-mark__pin">{m.finish ? <Icon name="flag" tone="flat" /> : m.n}</span>}
            <span className="wt-trial-mark__dist">{m.dist}</span>
        </div>
    );
}

export function TrialHud() {
    const s = useStore(trialStore);
    const touch = useStore(hudStore, (h) => h.touch);
    const useKey = useKeyCap('use');
    if (s.phase === 'idle') return null;

    if (s.phase === 'near') {
        return (
            <div className="wt-trial wt-trial--near" role="status">
                <div className="wt-trial__card">
                    <b className="wt-trial__name"><Icon name="flag" tone="flat" />{s.name}</b>
                    <span className="wt-trial__best">{s.best !== null ? <>Best <b>{fmtTime(s.best)}</b></> : 'No best yet'}</span>
                    <small className="wt-trial__tip">Tap jump just as you land to chain bigger hops</small>
                    <small className="wt-trial__how">{touch ? 'Tap Race to start' : <>Press <kbd className="wk-key">{useKey}</kbd> at the arch to start</>}</small>
                </div>
            </div>
        );
    }

    if (s.phase === 'finished' && s.result) {
        const r = s.result, prevBest = r.prev;
        const line = r.assisted ? 'Powers were on: not saved as a best'
            : r.newBest && prevBest !== null ? `New best! ${fmtDelta(r.time - prevBest)}`
            : r.newBest ? 'First finish: that’s your best to beat'
            : prevBest !== null ? `${fmtDelta(r.time - prevBest)} off your best` : '';
        return (
            <div className="wt-trial wt-trial--done" role="status" aria-live="polite">
                <div className={cx('wt-trial__result', r.newBest && 'is-best')}>
                    <span className="wt-trial__ribbon">{r.newBest ? 'New best' : 'Finish'}</span>
                    <b className="wt-trial__time" data-trial-time={r.time.toFixed(3)}>{fmtTime(r.time)}</b>
                    {line && <span className="wt-trial__line">{line}</span>}
                    <span className="wt-trial__stats">
                        {s.best !== null && <span>Best <b>{fmtTime(s.best)}</b></span>}
                        <span>Skip hops <b>{r.skips}</b></span>
                    </span>
                    <span className="wt-trial__btns">
                        <HudBtn id="trialRetry" tone="tang" icon="repeat" label="Race again" keyCap="R" onPress={() => trialControls.retry()} />
                        <HudBtn id="trialDone" tone="paper" icon="check" label="Done" keyCap="X" onPress={() => trialControls.quit()} />
                    </span>
                </div>
            </div>
        );
    }

    const racing = s.phase === 'running';
    const go = racing && s.t < 0.7;
    return (
        <div className="wt-trial wt-trial--run">
            <div className="wt-trial__ticket" role="timer" aria-label={`${s.name}: ${fmtTime(s.t)}, gate ${Math.min(s.passed + 1, s.total)} of ${s.total}`}>
                <span className="wt-trial__gates"><Icon name="flag" tone="flat" /><b>{s.passed}</b>/{s.total}</span>
                <b className="wt-trial__clock" data-trial-clock>{fmtTime(s.t)}</b>
                <span className="wt-trial__best">{s.best !== null ? <>Best <b>{fmtTime(s.best)}</b></> : 'No best'}</span>
            </div>
            <div className="wt-trial__next">Next: <b>{s.label}</b>{s.assisted && <em> · powers on, won’t count</em>}</div>
            {s.split && (
                <div key={s.split.id} className={cx('wt-trial__split', s.split.delta === null ? 'is-flat' : s.split.delta < 0 ? 'is-ahead' : 'is-behind')}>
                    {s.split.delta === null ? `Gate ${s.split.index}` : fmtDelta(s.split.delta)}
                </div>
            )}
            <span className="wt-trial__btns wt-trial__btns--run">
                <HudBtn id="trialRetry" tone="paper" icon="repeat" label="Retry" keyCap="R" onPress={() => trialControls.retry()} />
                <HudBtn id="trialQuit" tone="paper" icon="close" label="Quit" keyCap="X" onPress={() => trialControls.quit()} />
            </span>
            {s.phase === 'countdown' && <div key={s.count} className="wt-trial__count" aria-live="assertive">{s.count}</div>}
            {go && <div className="wt-trial__count is-go" aria-live="assertive">GO!</div>}
            {s.marker && <Marker m={s.marker} />}
        </div>
    );
}
