// Supporter moments on screen: a gold card at the top when someone joins the ranks, is gifted support, becomes a
// MVP+, arrives with a join message, or the New Server Fund reaches a milestone; and the thank-you I get when
// my own support is recorded, with everything it just unlocked.

import { useEffect } from 'react';
import { useStore } from 'zustand';
import { dropMoment, supportStore, type SupMoment } from '../../state/support';
import { toast } from '../../state/hud';
import { useApp } from '../app';
import { ui, uiStore } from '../store';
import { Button, Icon, cx } from '../kit';
import { launchFireworks, eventText } from './bind';
import { SupPill, pillVars } from './SupPill';
import { SHOP } from '../../../shared/shop';
import { FUND_TITLE, PERKS, aRank, RANK_DEFS, SUP_RANKS, fmtCents, levelOf, shownRank, type FundView, type Perk, type SupTag, type SupThanks } from '../../../shared/support';
import './support.css';

const SHOW_MS = 5600, JOIN_MS = 4200;

function MiniBar({ f }: { f: FundView }) {
    const frac = f.goal > 0 ? Math.min(1, f.raised / f.goal) : 0;
    return <div className="sp-mini"><i style={{ width: `${frac * 100}%` }} /></div>;
}

function MomentCard({ m }: { m: SupMoment }) {
    useEffect(() => { const t = setTimeout(() => dropMoment(m.id), m.k === 'join' ? JOIN_MS : SHOW_MS); return () => clearTimeout(t); }, [m.id]);
    let tag: SupTag | null | undefined, head: string, sub: string, icon: 'gift' | 'confetti' | 'starFour' | 'rocket' | 'handHeart';
    if (m.k === 'ms') {
        tag = { s: 1 };
        icon = m.ms >= 1 ? 'rocket' : 'confetti';
        head = m.ms >= 1 ? 'The new server is funded!' : `The ${FUND_TITLE} hit ${Math.round(m.ms * 100)}%!`;
        sub = m.ms >= 1 ? 'Thank you, everyone. You did this.' : `${fmtCents(m.fund.raised)} of ${fmtCents(m.fund.goal)} · thank you, everyone`;
    } else if (m.k === 'join') {
        tag = m.sup; icon = 'starFour';
        head = `${m.name} has arrived!`;
        sub = `${shownRank(m.sup)?.name ?? 'Supporter'} · lighting up the festival`;
    } else {
        tag = m.e.sup;
        icon = m.e.k === 'gift' ? 'gift' : m.e.k === 'fund' ? 'handHeart' : 'confetti';
        head = m.e.k === 'gift' ? `${m.e.name} was gifted ${shownRank(m.e.sup)?.name ?? 'support'}!`
            : m.e.k === 'star' ? `${m.e.name} is MVP+!`
            : m.e.k === 'rank' ? `${m.e.name} became ${aRank(shownRank(m.e.sup)?.name ?? 'supporter')}!`
            : `${m.e.name || 'Someone'} chipped in!`;
        sub = m.e.k === 'gift' ? `From ${m.e.from || 'a kind stranger'} · thank you for helping fund the new server` : m.e.k === 'fund' ? eventText(m.e) : 'Thank you for helping fund the new server';
    }
    return (
        <div className={cx('sp-moment', `sp-moment--${m.k}`, m.k === 'ms' && m.ms >= 1 && 'is-goal')} style={pillVars(tag)} role="status">
            <span className="sp-moment__icon" aria-hidden="true"><Icon name={icon} /></span>
            <div className="sp-moment__text">
                <b>{head}</b>
                <span>{sub}</span>
                {m.k === 'ms' && <MiniBar f={m.fund} />}
            </div>
            {m.k !== 'ms' && tag && <SupPill tag={tag} size="sm" className="sp-moment__pill" />}
        </div>
    );
}

/** the moment at the front of the queue */
export function Moments() {
    const moments = useStore(supportStore, (s) => s.moments);
    const m = moments[0];
    if (!m) return null;
    return <div className="sp-moments" aria-live="polite"><MomentCard key={m.id} m={m} /></div>;
}

/** the perks between two tags: what my support just unlocked */
function unlocked(was: SupTag | null, now: SupTag | null): Perk[] {
    const out: Perk[] = [];
    const from = levelOf(was), to = levelOf(now);
    for (const r of SUP_RANKS) { const lv = RANK_DEFS[r].level; if (lv > from && lv <= to) out.push(...PERKS[r]); }
    if (to >= 4 && from < 4) out.push(...PERKS.star.filter(p => p.icon !== 'stack'));
    return out;
}

export function closeThanks(): void {
    supportStore.setState({ thanks: null });
    uiStore.setState({ supThanks: false });
}

/** my thank-you: what I am now, what it unlocked, and what it did for the fund */
export function Thanks() {
    const app = useApp();
    const t = useStore(supportStore, (s) => s.thanks) as SupThanks;
    const r = shownRank(t.sup), perks = unlocked(t.was, t.sup).slice(0, 6);
    const pct = t.fund.goal > 0 ? Math.min(100, Math.floor((t.fund.raised / t.fund.goal) * 100)) : 0;
    const head = t.k === 'gift' ? `${t.from || 'A kind stranger'} gifted you ${r?.name ?? 'support'}!`
        : t.k === 'star' ? 'You\'re MVP+!'
        : r ? `You're ${aRank(r.name)}!` : 'Thank you!';
    return (
        <div className="wk sp-thx-wrap" onPointerDown={(e) => { if (e.target === e.currentTarget) closeThanks(); }}>
            <div className="sp-thx" role="dialog" aria-modal="true" aria-label={head} style={pillVars(t.sup)}>
                <div className="sp-thx__rays" aria-hidden="true" />
                <button type="button" className="sp-thx__x" onClick={closeThanks} aria-label="Close"><Icon name="close" /></button>
                <span className="sp-thx__kicker"><Icon name="handHeart" />Thank you</span>
                {t.sup && <SupPill tag={t.sup} size="lg" className="sp-thx__pill" />}
                <h2 className="sp-thx__head">{head}</h2>
                <p className="sp-thx__lead">You just helped the whole town: the {FUND_TITLE} is at <b>{pct}%</b>.</p>
                <div className="sp-thx__fund"><MiniBar f={t.fund} /><span>{fmtCents(t.fund.raised)} of {fmtCents(t.fund.goal)}</span></div>
                {perks.length > 0 && (
                    <>
                        <p className="sp-thx__new">Unlocked</p>
                        <ul className="sp-thx__perks">{perks.map((p) => <li key={p.text}><Icon name="check" />{p.text}</li>)}</ul>
                    </>
                )}
                <div className="sp-thx__btns">
                    <Button tone="sun" icon="rocket" onClick={() => { const why = launchFireworks(app); if (why) toast(why, 2400); closeThanks(); }}>Launch fireworks</Button>
                    <Button tone="paper" icon="sparkle" onClick={() => { closeThanks(); ui.openMenu('support'); }}>See your perks</Button>
                </div>
            </div>
        </div>
    );
}

const SLOT_NAMES: Record<string, string> = { hat: 'Hat', faceAcc: 'Face', neck: 'Neck', shoulder: 'Shoulder buddy', back: 'Back', pkg: 'Full look' };

/** what Wobble Premium's daily present held: an avatar item, now in my Locker (or a thank-you once I own them all) */
export function PresentReveal() {
    const got = useStore(supportStore, (s) => s.reveal);
    const v = useStore(supportStore, (s) => s.present);
    if (!got) return null;
    const item = got.item ? SHOP.get(got.item) : undefined;
    const close = () => supportStore.setState({ reveal: null });
    return (
        <div className="wk sp-thx-wrap" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className="sp-thx sp-gift" role="dialog" aria-modal="true" aria-label="Your daily present">
                <div className="sp-thx__rays" aria-hidden="true" />
                <button type="button" className="sp-thx__x" onClick={close} aria-label="Close"><Icon name="close" /></button>
                <span className="sp-thx__kicker"><Icon name="gift" />Wobble Premium · daily present</span>
                {item ? (
                    <>
                        <span className={`sp-gift__tier sp-gift__tier--${item.tier}`}>{item.tier}</span>
                        <h2 className="sp-thx__head">{item.name}!</h2>
                        <p className="sp-thx__lead">A new {(SLOT_NAMES[item.slot] ?? 'item').toLowerCase()} for your look. It's in your Locker now, yours for good.</p>
                    </>
                ) : (
                    <>
                        <h2 className="sp-thx__head">You have everything!</h2>
                        <p className="sp-thx__lead">You own every item a present can hold. Thank you for supporting the town!</p>
                    </>
                )}
                {v && <p className="sp-gift__streak"><Icon name="fire" />{v.streak > 1 ? `${v.streak} days in a row` : 'Come back tomorrow for another'} · {v.total} opened</p>}
                <div className="sp-thx__btns">
                    {item && <Button tone="sun" icon="locker" onClick={() => { close(); ui.openMenu('avatar'); }}>Try it on</Button>}
                    <Button tone="paper" icon="check" onClick={close}>Nice!</Button>
                </div>
            </div>
        </div>
    );
}
