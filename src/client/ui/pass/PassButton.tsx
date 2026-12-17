// The Wobble Pass on the HUD: a gold medallion with my level in a ring that fills with XP, the pass's name, a thin XP
// bar, Free or Supporter, and a red count when rewards are waiting. A sheen sweeps across it now and then.

import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { cx } from '../kit';
import { openPass, passStore, readyCount } from '../../state/pass';
import { XP_PER_LEVEL, PASS_LEVELS, levelOfXp } from '../../../shared/pass';

export function PassButton({ low = false }: { low?: boolean }) {
    const v = useStore(passStore, (s) => s.v);
    if (!v) return null;
    const { lv, into } = levelOfXp(v.xp), ready = readyCount(v), max = lv >= PASS_LEVELS;
    const p = max ? 1 : into / XP_PER_LEVEL;
    return (
        <button type="button" id="passBtn" className={cx('wpass-hud', low && 'is-low', v.prem && 'is-prem', ready > 0 && 'is-ready')} onClick={openPass}
            title={`Wobble Pass: level ${lv}${ready ? `, ${ready} reward${ready === 1 ? '' : 's'} to claim` : ''}`} aria-label={`Wobble Pass, level ${lv}${ready ? `, ${ready} to claim` : ''}`}>
            <span className="wpass-hud__shine" aria-hidden="true" />
            <span className="wpass-hud__medal" style={{ '--wp-p': `${p * 360}deg` } as React.CSSProperties} aria-hidden="true">
                <span className="wpass-hud__coin"><small>LV</small><b>{lv}</b></span>
            </span>
            <span className="wpass-hud__txt">
                <span className="wpass-hud__title">WOBBLE PASS</span>
                <span className="wpass-hud__bar"><i style={{ width: `${p * 100}%` }} /></span>
                <span className="wpass-hud__sub">
                    {v.prem ? <span className="wpass-hud__tag is-prem"><Icon name="crown" />Supporter</span> : <span className="wpass-hud__tag">Free</span>}
                    <span>{max ? 'Max level' : `${into}/${XP_PER_LEVEL} XP`}</span>
                </span>
            </span>
            {ready > 0 && <span className="wpass-hud__dot">{ready > 99 ? '99+' : ready}</span>}
        </button>
    );
}
