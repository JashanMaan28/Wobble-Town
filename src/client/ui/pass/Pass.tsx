// The Wobble Pass screen (state/pass.ts): the season and its countdown, my level and XP, how to earn XP, and the
// track: 50 levels side by side, the free reward on top and the supporter reward underneath, a progress rail between.
// Claim one by clicking it, or everything ready at once. The supporter track shows locked (with what it's worth) to
// anyone without a rank, and points to the Supporters screen.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import { cx } from '../kit';
import { ui } from '../store';
import { toast } from '../../state/hud';
import { accountStore } from '../../state/account';
import { claimPass, closePass, passStore, readyCount } from '../../state/pass';
import { openJobBoard } from '../../state/jobs';
import { useThumb } from '../common/thumbs';
import { WobuxIcon } from '../common/Wobux';
import { DEFAULT_AVATAR } from '../../engine/avatar/items';
import { SHOP } from '../../../shared/shop';
import {
    PASS_LEVELS, SUPPORTER_XP_BOOST, XP, XP_PER_LEVEL, levelOfXp, rewardAt, rewardText, seasonName, trackWobux,
    type PassReward, type PassTrack, type PassView,
} from '../../../shared/pass';
import { JOBS } from '../../../shared/jobs';
import './pass.css';

const mannequin = { ...DEFAULT_AVATAR, hair: 'buzz' } as const;

/** "6d 10h", "3h 12m", "9m" */
function left(ms: number): string {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m % 60}m`;
}

function ItemArt({ id }: { id: string }) {
    const { engine } = useApp();
    const item = SHOP.get(id);
    const url = useThumb(`pass:${id}`, () => (item && item.slot !== 'gumpass' ? engine.thumbnails.item(item.slot, id, mannequin, 128) : ''));
    return url ? <img src={url} alt="" draggable={false} /> : <Icon name="gift" />;
}

function RewardArt({ r }: { r: PassReward }) {
    if (r.k === 'wobux') return <span className="wpass-art wpass-art--wbx"><WobuxIcon sparkle={r.n >= 50} /><b>{r.n}</b></span>;
    if (r.k === 'chips') return <span className="wpass-art wpass-art--chips"><span className="wpass-chip" aria-hidden="true" /><b>{r.n}</b></span>;
    return <span className="wpass-art wpass-art--item"><ItemArt id={r.id} /></span>;
}

type CellState = 'claimed' | 'ready' | 'next' | 'locked' | 'prem';

function Cell({ track, lv, st, onClaim }: { track: PassTrack; lv: number; st: CellState; onClaim: () => void }) {
    const r = rewardAt(track, lv);
    const tier = r.k === 'item' ? SHOP.get(r.id)?.tier ?? 'common' : r.k === 'wobux' && r.n >= 100 ? 'epic' : 'none';
    const label = rewardText(r);
    return (
        <button type="button" className={cx('wpass-cell', `wpass-cell--${track}`, `is-${st}`, lv % 10 === 0 && 'is-mile', lv === PASS_LEVELS && 'is-final')} data-tier={tier}
            onClick={st === 'ready' ? onClaim : undefined} aria-disabled={st !== 'ready'}
            title={`Level ${lv} · ${label}${st === 'claimed' ? ' · claimed' : st === 'ready' ? ' · click to claim' : st === 'prem' ? ' · supporter track' : ''}`}>
            {r.k === 'item' && <span className="wpass-cell__tier">{tier}</span>}
            <RewardArt r={r} />
            <span className="wpass-cell__name">{r.k === 'item' ? label : r.k === 'wobux' ? 'Wobux' : 'Gold Chips'}</span>
            {st === 'claimed' && <span className="wpass-cell__tick"><Icon name="check" /></span>}
            {(st === 'prem' || st === 'locked') && <span className="wpass-cell__lock"><Icon name="lock" /></span>}
            {st === 'ready' && <span className="wpass-cell__claim">Claim</span>}
        </button>
    );
}

function stateOf(v: PassView, track: PassTrack, lv: number): CellState {
    const reached = lv <= levelOfXp(v.xp).lv;
    if (track === 'prem' && !v.prem) return 'prem';
    if ((track === 'free' ? v.free : v.premClaimed).includes(lv)) return 'claimed';
    if (reached) return 'ready';
    return lv === levelOfXp(v.xp).lv + 1 ? 'next' : 'locked';
}

/** the last claim already shown, so reopening the pass doesn't show it again */
let shownN = 0;

/** what just got claimed, popping up over the track */
function Got() {
    const got = useStore(passStore, (s) => s.got);
    const [shown, setShown] = useState<typeof got>(null);
    useEffect(() => {
        if (!got || got.n <= shownN) return;
        shownN = got.n;
        setShown(got);
        const t = setTimeout(() => setShown(null), 3600);
        return () => clearTimeout(t);
    }, [got?.n]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!shown) return null;
    const list = shown.list.slice(0, 8);
    return (
        <div className="wpass-got" role="status" onClick={() => setShown(null)}>
            <span className="wpass-got__kicker"><Icon name="sparkle" /> Claimed {shown.list.length === 1 ? 'a reward' : `${shown.list.length} rewards`}!</span>
            <div className="wpass-got__row">
                {list.map((g) => (
                    <div key={`${g.track}${g.lv}`} className={cx('wpass-got__card', g.track === 'prem' && 'is-prem')}>
                        <RewardArt r={g.dup && g.r.k === 'item' ? { k: 'wobux', n: g.r.n } : g.r} />
                        <span>{g.dup && g.r.k === 'item' ? `${g.r.n} Wobux (had it)` : rewardText(g.r)}</span>
                    </div>
                ))}
                {shown.list.length > list.length && <div className="wpass-got__more">+{shown.list.length - list.length} more</div>}
            </div>
        </div>
    );
}

export function PassScreen() {
    const open = useStore(passStore, (s) => s.open);
    const v = useStore(passStore, (s) => s.v);
    const busy = useStore(passStore, (s) => s.busy);
    const signed = useStore(accountStore, (s) => !!s.acct);
    const [now, setNow] = useState(() => Date.now());
    const track = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const t = setInterval(() => setNow(Date.now()), 30_000);
        const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closePass(); } };
        window.addEventListener('keydown', k, true);
        return () => { clearInterval(t); window.removeEventListener('keydown', k, true); };
    }, [open]);
    // the mouse wheel scrolls the track sideways (a wheel only goes up and down)
    useEffect(() => {
        const el = track.current;
        if (!open || !el) return;
        const wheel = (e: WheelEvent) => {
            const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
            if (!d) return;
            e.preventDefault();
            el.scrollLeft += d * (e.deltaMode === 1 ? 40 : 1.4);
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => el.removeEventListener('wheel', wheel);
    }, [open, !!v]); // eslint-disable-line react-hooks/exhaustive-deps
    // open at my level
    const lvNow = v ? levelOfXp(v.xp).lv : 0;
    useEffect(() => {
        const el = track.current;
        if (!open || !el) return;
        const col = el.querySelector<HTMLElement>(`[data-lv="${Math.max(1, lvNow - 1)}"]`);
        if (col) el.scrollLeft = col.offsetLeft - 120;
    }, [open, !!v]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!open) return null;
    const claim = async (lv?: number, t?: PassTrack) => { const e = await claimPass(lv, t); if (e) toast(e, 2600); };
    const { lv, into } = v ? levelOfXp(v.xp) : { lv: 0, into: 0 };
    const ready = readyCount(v);
    const worth = Math.floor(trackWobux('prem') / 1000) * 1000;
    const levels = Array.from({ length: PASS_LEVELS }, (_, i) => i + 1);
    const fill = Math.min(1, (lv + (lv >= PASS_LEVELS ? 0 : into / XP_PER_LEVEL)) / PASS_LEVELS);
    return (
        <div className="wk wpass-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closePass(); }}>
            <div className="wpass" role="dialog" aria-modal="true" aria-label="Wobble Pass">
                <span className="wpass__glow" aria-hidden="true" />
                <header className="wpass__head">
                    <div className="wpass__brand">
                        <span className="wpass__logo">WOBBLE PASS</span>
                        <span className="wpass__season">Season {v?.season ?? 1} · {seasonName(v?.season ?? 1)}</span>
                    </div>
                    {v && <span className="wpass__time"><Icon name="hourglass" /> {left(v.ends - now)} left</span>}
                    <button type="button" className="wpass__x" onClick={closePass} aria-label="Close" title="Close (Esc)"><Icon name="close" /></button>
                </header>

                {!signed ? (
                    <div className="wpass__guest">
                        <p>The Wobble Pass levels up as you play: 50 levels of Wobux, Gold Chips and avatar items, free. Make an account to start climbing.</p>
                        <Button tone="leaf" size="lg" onClick={() => { closePass(); ui.openMenu('account'); }}>Make a free account</Button>
                    </div>
                ) : (
                    <>
                        <div className="wpass__level">
                            <span className="wpass__badge"><small>LVL</small><b>{lv}</b></span>
                            <div className="wpass__xp">
                                <div className="wpass__xpline">
                                    <b>{lv >= PASS_LEVELS ? 'Max level!' : `XP to level ${lv + 1}`}</b>
                                    <span>{lv >= PASS_LEVELS ? 'Every reward reached' : `${into} / ${XP_PER_LEVEL}`}</span>
                                </div>
                                <div className="wpass__bar"><i style={{ width: `${(lv >= PASS_LEVELS ? 1 : into / XP_PER_LEVEL) * 100}%` }} /></div>
                                <div className="wpass__earn">
                                    <span>Play a match <b>+{XP.match}</b></span>
                                    <span>Win <b>+{XP.win}</b></span>
                                    <span>Daily challenge <b>+{XP.challenge}</b></span>
                                    <span>Daily login <b>+{XP.login}</b></span>
                                    <button type="button" onClick={() => { closePass(); openJobBoard(); }}>Job shift <b>+{JOBS.gardener.xp}–{JOBS.courier.xp}</b></button>
                                    {v?.prem && <span className="is-prem">Supporter boost <b>+{Math.round(SUPPORTER_XP_BOOST * 100)}%</b></span>}
                                </div>
                            </div>
                        </div>

                        <div className="wpass__trackwrap">
                            <div className="wpass__labels" aria-hidden="true">
                                <span className="wpass__lab wpass__lab--free">FREE</span>
                                <span className="wpass__lab wpass__lab--rail" />
                                <span className="wpass__lab wpass__lab--prem"><Icon name="crown" />SUPPORTER</span>
                            </div>
                            <div className="wpass__track" ref={track}>
                                <div className="wpass__grid" style={{ '--ps-n': PASS_LEVELS } as React.CSSProperties}>
                                    <div className="wpass__rail" aria-hidden="true"><i style={{ width: `${fill * 100}%` }} /></div>
                                    {levels.map((l) => (
                                        <div key={l} className="wpass__col" data-lv={l}>
                                            {v ? <Cell track="free" lv={l} st={stateOf(v, 'free', l)} onClaim={() => void claim(l, 'free')} /> : <span className="wpass-cell is-locked" />}
                                            <span className={cx('wpass__num', l <= lv && 'is-on', l === lv + 1 && 'is-next', l % 10 === 0 && 'is-mile')}>{l}</span>
                                            {v ? <Cell track="prem" lv={l} st={stateOf(v, 'prem', l)} onClaim={() => void claim(l, 'prem')} /> : <span className="wpass-cell is-locked" />}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <Got />
                        </div>

                        <footer className="wpass__foot">
                            {v && !v.prem && (
                                <div className="wpass__upsell">
                                    <Icon name="crown" />
                                    <div>
                                        <b>Unlock the Supporter track</b>
                                        <span>Over {worth.toLocaleString('en-US')} Wobux of rewards and items, like the Baby Phoenix and Crystal Wings. Any rank unlocks every level you've reached, plus double daily rewards and +25% XP.</span>
                                    </div>
                                    <Button tone="sun" onClick={() => { closePass(); ui.openMenu('support'); }}>Become a supporter</Button>
                                </div>
                            )}
                            <Button tone="leaf" size="lg" disabled={!ready || busy} onClick={() => void claim()} className="wpass__claim">
                                {ready ? `Claim all (${ready})` : 'Nothing to claim yet'}
                            </Button>
                        </footer>
                    </>
                )}
            </div>
        </div>
    );
}
