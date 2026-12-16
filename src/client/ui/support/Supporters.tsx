// The Supporters screen: the New Server Fund and why it matters, where I stand, the four ranks and every perk they
// give, my perks to set (glow, join message, fireworks), how gifting works, and the Wall of Thanks. Everything it
// promises is real (shared/support.ts PERKS): keep it that way.

import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { sessionStore } from '../../state/session';
import { loadSupport, supportStore } from '../../state/support';
import { toast } from '../../state/hud';
import type { IconName } from '../../icons/core';
import { useApp } from '../app';
import { ui } from '../store';
import { Button, Icon, Spinner, Switch, cx } from '../kit';
import { SubScreen } from '../menu/SubScreen';
import { launchFireworks } from './bind';
import { RankPill, StarMark, SupPill, pillVars, supNameColor } from './SupPill';
import {
    FUND_MILESTONES, FUND_TITLE, FUND_WHY, FW_GAP_MS, GLOWS, KOFI_URL, PERKS, RANK_DEFS, STAR_DAYS,
    fmtCents, levelOf, nextRank, rankFor, shownRank, tagFor, type FundView, type PerkIcon, type SupMe, type SupTag,
} from '../../../shared/support';
import './support.css';

const PERK_ICON: Record<PerkIcon, IconName> = {
    tag: 'tag', chat: 'chat', firework: 'confetti', wall: 'handHeart', shout: 'megaphone', glow: 'bulb', arrive: 'starFour',
    palette: 'palette', stack: 'starFour', crown: 'crown', gift: 'gift', heart: 'heart', calendar: 'calendar',
};

const CARDS = ['sparkler', 'lantern', 'beacon', 'star'] as const;
type CardId = (typeof CARDS)[number];
const BELOW: Partial<Record<CardId, string>> = { lantern: 'Everything in Sparkler, plus', beacon: 'Everything in Lantern, plus', star: 'While it lasts:' };

const dateOf = (t: number): string => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** the fund's bar, with a notch at each milestone */
function FundBar({ f, big }: { f: FundView; big?: boolean }) {
    const frac = f.goal > 0 ? Math.min(1, f.raised / f.goal) : 0;
    return (
        <div className={cx('sp-fbar', big && 'sp-fbar--big', frac >= 1 && 'is-full')} role="progressbar" aria-valuemin={0} aria-valuemax={f.goal} aria-valuenow={f.raised} aria-label={`${fmtCents(f.raised)} of ${fmtCents(f.goal)}`}>
            <div className="sp-fbar__fill" style={{ width: `${frac * 100}%` }}><i className="sp-fbar__shine" /></div>
            {FUND_MILESTONES.slice(0, -1).map((m) => <span key={m} className={cx('sp-fbar__notch', frac >= m && 'is-hit')} style={{ left: `${m * 100}%` }} />)}
        </div>
    );
}

/** the top of the screen: what we're saving for, how far along we are, and the way to help */
function Hero({ f }: { f: FundView | null }) {
    const pct = f && f.goal > 0 ? Math.min(100, Math.floor((f.raised / f.goal) * 100)) : 0;
    return (
        <section className="sp-hero" aria-label={FUND_TITLE}>
            <div className="sp-hero__sky" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
            <div className="sp-hero__main">
                <span className="sp-hero__kicker"><Icon name="server" />{FUND_TITLE}</span>
                <h2 className="sp-hero__title">Help us build Wobble Town a real home</h2>
                <p className="sp-hero__why">{FUND_WHY}</p>
                <div className="sp-hero__cta">
                    {KOFI_URL
                        ? <a className="sp-kofi" href={KOFI_URL} target="_blank" rel="noopener noreferrer"><Icon name="coffee" />Support on Ko-fi</a>
                        : <span className="sp-kofi is-soon" aria-disabled="true"><Icon name="coffee" />Ko-fi page coming soon</span>}
                    <small>Put your Wobble Town username in the Ko-fi message so we can find you.</small>
                </div>
            </div>
            <div className="sp-fund">
                {f ? (
                    <>
                        <div className="sp-fund__nums">
                            <b className="sp-fund__raised">{fmtCents(f.raised)}</b>
                            <span>raised of {fmtCents(f.goal)}</span>
                        </div>
                        <FundBar f={f} big />
                        <div className="sp-fund__foot">
                            <span><b>{pct}%</b> there</span>
                            <span><Icon name="people" /><b>{f.backers}</b> {f.backers === 1 ? 'backer' : 'backers'}</span>
                        </div>
                        <ul className="sp-fund__ms" aria-label="Milestones">
                            {FUND_MILESTONES.map((m) => (
                                <li key={m} className={cx(f.raised >= f.goal * m && 'is-hit')}>
                                    <Icon name={m >= 1 ? 'rocket' : 'confetti'} />
                                    <span>{m >= 1 ? 'New server!' : `${m * 100}%`}</span>
                                </li>
                            ))}
                        </ul>
                        <p className="sp-fund__note">Each milestone sets off fireworks over the plaza for everyone in town.</p>
                    </>
                ) : <Spinner />}
            </div>
        </section>
    );
}

/** where I stand: my rank, what I've given, how close the next rank is, Festival Star */
function MyStatus({ me, mine }: { me: SupMe | null; mine: SupTag | null }) {
    const acct = useStore(accountStore, (s) => s.acct);
    if (!acct) {
        return (
            <section className="sp-me sp-me--guest">
                <Icon name="handHeart" className="sp-me__big" />
                <div><b>Supporters need an account</b><p>Ranks, perks and your name on the Wall of Thanks all live on your account.</p></div>
                <Button tone="sun" icon="sparkle" onClick={() => ui.go('account')}>Make a free account</Button>
            </section>
        );
    }
    const cents = me?.cents ?? 0, next = nextRank(cents), r = rankFor(cents);
    const starOn = !!me && me.star > Date.now();
    const lo = r ? RANK_DEFS[r].cents : 0, hi = next ? RANK_DEFS[next.r].cents : lo;
    return (
        <section className={cx('sp-me', mine && 'is-sup')} style={pillVars(mine)}>
            <div className="sp-me__rank">
                {mine ? <SupPill tag={mine} size="lg" /> : <span className="sp-me__none">Not a supporter yet</span>}
                <span className="sp-me__u">@{acct.u}</span>
            </div>
            <div className="sp-me__stats">
                <div><b>{fmtCents(cents)}</b><span>given</span></div>
                <div><b>{me?.gifts ?? 0}</b><span>{me?.gifts === 1 ? 'gift' : 'gifts'} sent</span></div>
                <div><b>{me?.since ? dateOf(me.since) : '-'}</b><span>supporting since</span></div>
            </div>
            <div className="sp-me__next">
                {next ? (
                    <>
                        <div className="sp-me__nexttop"><span>{fmtCents(next.left)} more for <b>{RANK_DEFS[next.r].name}</b></span><RankPill r={next.r} size="sm" /></div>
                        <div className="sp-mbar"><i style={{ width: `${hi > lo ? ((cents - lo) / (hi - lo)) * 100 : 0}%` }} /></div>
                    </>
                ) : <div className="sp-me__nexttop"><span><b>Beacon for life.</b> You're the brightest light in town.</span></div>}
                <p className={cx('sp-me__star', starOn && 'is-on')}>
                    <StarMark />
                    {starOn ? <>Festival Star until <b>{dateOf(me!.star)}</b></> : 'Festival Star: not active'}
                </p>
            </div>
        </section>
    );
}

/** one rank: its pill, price, what it's for, and every perk it adds */
function RankCard({ id, mine }: { id: CardId; mine: SupTag | null }) {
    const d = RANK_DEFS[id], lv = levelOf(mine);
    const have = id === 'star' ? lv >= 4 : levelOf({ r: id }) <= levelOf({ r: mine?.r });
    return (
        <article className={cx('sp-card', `sp-card--${id}`, have && 'is-have')} style={pillVars(id === 'star' ? { s: 1 } : { r: id })}>
            {id === 'star' && <span className="sp-card__ribbon">Monthly</span>}
            <header className="sp-card__head">
                <RankPill r={id} size="md" />
                <h3>{d.name}</h3>
                <p className="sp-card__price"><b>{fmtCents(d.cents)}</b><span>{id === 'star' ? ' / month' : ' once · yours forever'}</span></p>
                <p className="sp-card__blurb">{d.blurb}</p>
            </header>
            {BELOW[id] && <p className="sp-card__below">{BELOW[id]}</p>}
            <ul className="sp-card__perks">
                {PERKS[id].map((p) => <li key={p.text}><Icon name={PERK_ICON[p.icon]} /><span>{p.text}</span></li>)}
            </ul>
            <footer className="sp-card__foot">
                {have ? <span className="sp-card__have"><Icon name="check" />{id === 'star' ? 'You\'re a Festival Star' : 'Unlocked'}</span>
                    : <span className="sp-card__how">{id === 'star' ? `${STAR_DAYS} days per payment` : `Give ${fmtCents(d.cents)} in total`}</span>}
            </footer>
        </article>
    );
}

/** a name tag as the town draws it, for the glow picker */
function TagPreview({ name, tag }: { name: string; tag: SupTag }) {
    const col = supNameColor(tag);
    return (
        <div className="sp-preview" aria-label="Your name tag">
            <span className="sp-preview__tag"><SupPill tag={tag} size="md" /><b style={col ? { color: col, textShadow: `0 0 12px ${col}` } : undefined}>{name}</b></span>
        </div>
    );
}

/** my perks to set: glow, join message, fireworks */
function MyPerks({ me, mine }: { me: SupMe; mine: SupTag }) {
    const app = useApp();
    const name = useStore(sessionStore, (s) => s.me.name);
    const fwAt = useStore(supportStore, (s) => s.fwAt);
    const [now, setNow] = useState(Date.now());
    const lv = levelOf(mine);
    const gap = FW_GAP_MS[lv], left = Math.max(0, fwAt + gap - now);
    useEffect(() => { if (!left) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [left > 0]);
    const set = (a: { glow?: string; join?: boolean }) => app.net.sup('set', a);
    // what I'd look like with a glow (shown before the server says yes)
    const preview: SupTag = { ...mine, ...(me.glow ? { g: me.glow } : {}) };
    return (
        <section className="sp-perks" aria-label="Your perks">
            <h3 className="sp-h"><Icon name="sparkle" />Your perks</h3>
            <div className="sp-perks__grid">
                <div className="sp-perks__box sp-perks__glow">
                    <TagPreview name={name} tag={preview} />
                    <p className="sp-perks__label">Glow colour {lv < 2 && <small>· comes with Lantern</small>}</p>
                    <div className="sp-swatches" role="radiogroup" aria-label="Glow colour">
                        <button type="button" role="radio" aria-checked={!me.glow} className={cx('sp-sw sp-sw--rank', !me.glow && 'is-on')} onClick={() => set({ glow: '' })} title="Your rank's colour" disabled={lv < 2}>
                            <i style={pillVars({ r: mine.r, s: mine.s })} />
                        </button>
                        {GLOWS.map((g) => {
                            const locked = lv < g.min;
                            return (
                                <button key={g.id} type="button" role="radio" aria-checked={me.glow === g.id} className={cx('sp-sw', me.glow === g.id && 'is-on', locked && 'is-locked')}
                                    onClick={() => (locked ? toast(g.min >= 4 ? 'Gold Leaf is for Festival Stars' : g.min >= 3 ? `${g.name} comes with Beacon` : 'Glows come with Lantern', 2000) : set({ glow: g.id }))}
                                    title={g.name + (locked ? (g.min >= 4 ? ' · Festival Star' : g.min >= 3 ? ' · Beacon' : ' · Lantern') : '')}>
                                    <i style={{ background: `linear-gradient(145deg, ${g.col}, ${g.col2})` }} />
                                    {locked && <Icon name="lock" className="sp-sw__lock" />}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div className="sp-perks__box">
                    <p className="sp-perks__label"><Icon name="confetti" />Fireworks</p>
                    <p className="sp-perks__hint">Launch them where you stand: everyone in town sees them. Or type <kbd>/fw</kbd> in chat.</p>
                    <Button tone="sun" icon="rocket" wide disabled={left > 0} onClick={() => { const why = launchFireworks(app); if (why) toast(why, 2400); else { setNow(Date.now()); ui.closeMenu(); } }}>
                        {left > 0 ? `Ready in ${Math.ceil(left / 1000)}s` : 'Launch fireworks'}
                    </Button>
                    <small className="sp-perks__fine">Every {gap / 1000} seconds at your rank</small>
                </div>
                <div className="sp-perks__box">
                    <p className="sp-perks__label"><Icon name="megaphone" />Join message</p>
                    <p className="sp-perks__hint">{lv >= 2 ? 'Tell the town when you arrive at the festival.' : 'Comes with Lantern: the town hears when you arrive.'}</p>
                    <Switch on={lv >= 2 && me.join} onChange={(on: boolean) => set({ join: on })} label="Join message" disabled={lv < 2} />
                </div>
            </div>
        </section>
    );
}

/** how gifting works */
function Gifting() {
    return (
        <section className="sp-gift">
            <Icon name="gift" className="sp-gift__icon" />
            <div>
                <h3>Gift a rank to a friend</h3>
                <p>Put their username in your Ko-fi message and the rank goes to them. The whole town sees who gifted it, or you can stay a <b>kind stranger</b>. Gifting counts toward the fund just the same.</p>
            </div>
        </section>
    );
}

/** everyone who's supported: Festival Stars and the highest ranks first */
function Wall() {
    const view = useStore(supportStore, (s) => s.view);
    const loading = useStore(supportStore, (s) => s.loading);
    const err = useStore(supportStore, (s) => s.loadErr);
    return (
        <section className="sp-wall" aria-label="Wall of Thanks">
            <h3 className="sp-h"><Icon name="handHeart" />Wall of Thanks {view && <span className="sp-h__n">{view.wall.length}</span>}</h3>
            {!view ? (loading ? <Spinner /> : <p className="sp-empty">{err || 'Couldn\'t load the wall'}</p>) : view.wall.length === 0 ? (
                <p className="sp-empty">No names yet. The first supporter's name goes right here.</p>
            ) : (
                <ul className="sp-wall__list">
                    {view.wall.map((w) => {
                        const tag: SupTag = tagFor(w.r ? RANK_DEFS[w.r].cents : 0, w.s ? Infinity : 0, w.g ?? '', Date.now()) ?? {};
                        const col = supNameColor(tag);
                        return (
                            <li key={w.u} className={cx('sp-wall__item', `sp-wall__item--l${levelOf(tag)}`)} style={pillVars(tag)}>
                                <SupPill tag={tag} size="xs" />
                                <b style={col ? { color: col } : undefined}>{w.u}</b>
                                {!!w.gifts && <span className="sp-wall__gifts" title={`${w.gifts} gift${w.gifts === 1 ? '' : 's'} sent`}><Icon name="gift" />{w.gifts}</span>}
                            </li>
                        );
                    })}
                </ul>
            )}
            {view && view.gifters.length > 0 && (
                <div className="sp-gifters">
                    <p className="sp-perks__label"><Icon name="gift" />Most generous</p>
                    <ol>{view.gifters.map((g) => <li key={g.u}><b>{g.u}</b><span>{g.gifts} gift{g.gifts === 1 ? '' : 's'}</span></li>)}</ol>
                </div>
            )}
        </section>
    );
}

export function SupportScreen() {
    const app = useApp();
    const fund = useStore(supportStore, (s) => s.fund);
    const me = useStore(supportStore, (s) => s.me);
    const mine = useStore(supportStore, (s) => s.mine);
    const view = useStore(supportStore, (s) => s.view);
    useEffect(() => {
        if (!view) void loadSupport(app.net);
        if (app.net.status === 'on' && app.net.you && !app.net.you.guest) app.net.sup('hi');
    }, [view === null]);
    const r = shownRank(mine);
    return (
        <SubScreen tab="support" right={r ? <SupPill tag={mine} size="md" /> : undefined}>
            <div className="sp">
                <Hero f={fund} />
                <MyStatus me={me} mine={mine} />
                <section className="sp-ranks" aria-label="Ranks">
                    <h3 className="sp-h"><Icon name="crown" />Supporter ranks</h3>
                    <p className="sp-sub">Everything you give adds up, so you never lose a rank. Monthly payments count toward a permanent rank too.</p>
                    <div className="sp-cards">{CARDS.map((id) => <RankCard key={id} id={id} mine={mine} />)}</div>
                </section>
                {mine && me && <MyPerks me={me} mine={mine} />}
                <Gifting />
                <Wall />
                <p className="sp-fair"><Icon name="shieldCheck" />Supporting never gives Wobux, casino credits, luck or any edge in a game. Every perk is for show, so Wobble Town stays fair for everyone.</p>
            </div>
        </SubScreen>
    );
}
