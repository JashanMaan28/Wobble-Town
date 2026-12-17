// The Supporters screen: the New Server Fund and why it matters, where I stand, the four ranks and every perk they
// give, a support ticket (donations are cash, handed over in person at a time the admin is free), my tickets, my perks
// to set (glow, join message, fireworks), and the Wall of Thanks. Everything it promises is real (shared/support.ts
// PERKS): keep it that way.

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { sessionStore } from '../../state/session';
import { changeTicket, loadSupport, makeTicket, pickTier, supportStore, ticketPick } from '../../state/support';
import { toast } from '../../state/hud';
import type { IconName } from '../../icons/core';
import { useApp } from '../app';
import { ui } from '../store';
import { Button, Icon, Seg, Spinner, Switch, cx } from '../kit';
import { SubScreen } from '../menu/SubScreen';
import { launchFireworks } from './bind';
import { RankPill, StarMark, SupPill, pillVars, supNameColor } from './SupPill';
import {
    FUND_MILESTONES, FUND_TITLE, FUND_WHY, FW_GAP_MS, GLOWS, MAX_OPEN_TICKETS, MAX_TICKET_MONTHS, MAX_TICKET_NOTE, PERKS, RANK_DEFS, STAR_DAYS, TICKET_TIERS,
    fmtCents, levelOf, nextRank, rankFor, shownRank, slotWhen, tagFor, ticketCents,
    type FundView, type MeetSlot, type PerkIcon, type SupMe, type SupTag, type TicketTier, type TicketView,
} from '../../../shared/support';
import './support.css';

const PERK_ICON: Record<PerkIcon, IconName> = {
    tag: 'tag', chat: 'chat', firework: 'confetti', wall: 'handHeart', shout: 'megaphone', glow: 'bulb', arrive: 'starFour',
    palette: 'palette', stack: 'starFour', crown: 'crown', gift: 'gift', heart: 'heart', calendar: 'calendar',
};

const CARDS = ['sparkler', 'lantern', 'beacon', 'star'] as const;
type CardId = (typeof CARDS)[number];
const BELOW: Partial<Record<CardId, string>> = { lantern: 'Everything in VIP, plus', beacon: 'Everything in VIP+, plus', star: 'While it lasts:' };

const dateOf = (t: number): string => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const tierName = (t: TicketTier, months: number): string => t === 'star' ? `MVP+ · ${months} month${months === 1 ? '' : 's'}` : RANK_DEFS[t].name;
/** scroll the ticket form into view */
const toTicket = (): void => document.getElementById('sp-ticket')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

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
                <h2 className="sp-hero__title">Want to help the town grow?</h2>
                <p className="sp-hero__why">{FUND_WHY}</p>
                <p className="sp-hero__why sp-hero__ask">Feel free to chip in! Every dollar goes to the new server, and you get supporter perks as our thank-you.</p>
                <div className="sp-hero__cta">
                    <button type="button" className="sp-cta" onClick={toTicket}><Icon name="handHeart" />Donate in person</button>
                    <small><b>Cash only</b>, handed over at school. No cards and nothing online.</small>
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

/** where I stand: my rank, what I've given, how close the next rank is, MVP+ */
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
                ) : <div className="sp-me__nexttop"><span><b>MVP for life.</b> The top rank there is.</span></div>}
                <p className={cx('sp-me__star', starOn && 'is-on')}>
                    <StarMark />
                    {starOn ? <>MVP+ until <b>{dateOf(me!.star)}</b></> : 'MVP+: not active'}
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
                {have && <span className="sp-card__have"><Icon name="check" />{id === 'star' ? 'You\'re MVP+' : 'Unlocked'}</span>}
                {(!have || id === 'star') && (
                    <button type="button" className="sp-card__pick" onClick={() => { pickTier(id); toTicket(); }}>
                        {id === 'star' ? (have ? 'Add a month' : `Choose ${d.name}`) : `Choose ${d.name}`}<Icon name="caretRight" />
                    </button>
                )}
                {!have && id === 'star' && <span className="sp-card__how">{STAR_DAYS} days per month paid</span>}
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
                    <p className="sp-perks__label">Glow colour {lv < 2 && <small>· comes with VIP+</small>}</p>
                    <div className="sp-swatches" role="radiogroup" aria-label="Glow colour">
                        <button type="button" role="radio" aria-checked={!me.glow} className={cx('sp-sw sp-sw--rank', !me.glow && 'is-on')} onClick={() => set({ glow: '' })} title="Your rank's colour" disabled={lv < 2}>
                            <i style={pillVars({ r: mine.r, s: mine.s })} />
                        </button>
                        {GLOWS.map((g) => {
                            const locked = lv < g.min;
                            return (
                                <button key={g.id} type="button" role="radio" aria-checked={me.glow === g.id} className={cx('sp-sw', me.glow === g.id && 'is-on', locked && 'is-locked')}
                                    onClick={() => (locked ? toast(g.min >= 4 ? 'Gold Leaf is for MVP+' : g.min >= 3 ? `${g.name} comes with MVP` : 'Glows come with VIP+', 2000) : set({ glow: g.id }))}
                                    title={g.name + (locked ? (g.min >= 4 ? ' · MVP+' : g.min >= 3 ? ' · MVP' : ' · VIP+') : '')}>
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
                    <p className="sp-perks__hint">{lv >= 2 ? 'Tell the town when you arrive at the festival.' : 'Comes with VIP+: the town hears when you arrive.'}</p>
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
                <p>On your ticket, choose <b>For a friend</b> and type their username. When you hand over the cash the rank goes to them, and the whole town sees who gifted it (or you can stay a <b>kind stranger</b>). Gifts count toward the fund just the same.</p>
            </div>
        </section>
    );
}

/** how a cash donation works, in three steps */
function HowItWorks() {
    const steps: { icon: IconName; h: string; p: string }[] = [
        { icon: 'crown', h: 'Pick a rank', p: 'Choose what you\'d like to give, for you or for a friend.' },
        { icon: 'calendar', h: 'Pick a time', p: 'Choose one of the times I\'m free, and where to meet.' },
        { icon: 'handHeart', h: 'Bring the cash', p: 'Hand it over in person. Your perks switch on as soon as I mark it paid.' },
    ];
    return (
        <ol className="sp-how" aria-label="How donating works">
            {steps.map((st) => (
                <li key={st.h}><Icon name={st.icon} /><b>{st.h}</b><p>{st.p}</p></li>
            ))}
        </ol>
    );
}

/** one time to meet, to pick */
function SlotOpt({ s, on, pick }: { s: MeetSlot; on: boolean; pick: () => void }) {
    return (
        <button type="button" role="radio" aria-checked={on} className={cx('sp-slot', on && 'is-on')} onClick={pick}>
            <Icon name="calendar" className="sp-slot__icon" />
            <span className="sp-slot__text"><b>{slotWhen(s)}</b><span><Icon name="pin" />{s.place}</span>{s.note && <small>{s.note}</small>}</span>
            <i className="sp-slot__dot" aria-hidden="true" />
        </button>
    );
}

/** make a support ticket: a rank, who it's for, when to meet, and the cash to bring */
function TicketMaker({ me, slots, open }: { me: SupMe | null; slots: MeetSlot[]; open: number }) {
    const app = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const picked = useStore(ticketPick, (s) => s);
    const [tier, setTier] = useState<TicketTier>('sparkler');
    const [months, setMonths] = useState(1);
    const [friend, setFriend] = useState(false);
    const [forU, setForU] = useState('');
    const [anon, setAnon] = useState(false);
    const [slot, setSlot] = useState(slots[0]?.id ?? 0);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const first = useRef(true);
    // a rank card's "Choose" button picks the rank here
    useEffect(() => { if (first.current) { first.current = false; if (!picked.tier) return; } if (picked.tier) setTier(picked.tier); }, [picked.n]);
    // always one of the posted times: the soonest until I pick another (and again if mine is taken away)
    useEffect(() => { if (!slots.some((x) => x.id === slot)) setSlot(slots[0]?.id ?? 0); }, [slots]);
    // a rank I have now (just paid, say) can't be asked for: move on to the next one I don't
    const total = friend ? 0 : me?.cents ?? 0;
    useEffect(() => {
        if (ticketCents(tier, months, total) === null) setTier(TICKET_TIERS.find((t) => ticketCents(t, months, total) !== null) ?? 'star');
    }, [tier, total]);
    if (!acct) {
        return (
            <section className="sp-tk" id="sp-ticket" aria-label="Make a support ticket">
                <h3 className="sp-h"><Icon name="handHeart" />Donate in person</h3>
                <HowItWorks />
                <div className="sp-tk__guest"><p>Supporter ranks live on your account, so make a free one first. It only takes a moment.</p>
                    <Button tone="sun" icon="sparkle" onClick={() => ui.go('account')}>Make a free account</Button></div>
            </section>
        );
    }
    // what it costs: what's still to go to that rank from what I've given (a friend's total isn't known here)
    const mine = ticketCents(tier, months, friend ? 0 : me?.cents ?? 0);
    const full = mine === null && !friend;
    const amt = mine ?? 0;
    const send = async (e: FormEvent) => {
        e.preventDefault();
        if (busy || full || !slot) return;
        if (friend && !forU.trim()) { setErr('Type your friend\'s username'); return; }
        setBusy(true); setErr('');
        const why = await makeTicket(app.net, { tier, months, for: friend ? forU : '', anon: friend && anon, slot, note });
        setBusy(false);
        if (why) { setErr(why); return; }
        toast('Ticket made! See you there', 3000);
        setNote(''); setForU(''); setFriend(false); setAnon(false);
        document.getElementById('sp-mytickets')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    return (
        <section className="sp-tk" id="sp-ticket" aria-label="Make a support ticket">
            <h3 className="sp-h"><Icon name="handHeart" />Donate in person</h3>
            <p className="sp-sub">Do you want to support the game? Make a ticket, meet me at school, and hand over the cash. It's a donation to the server, and it comes with every supporter perk above.</p>
            <HowItWorks />
            <form className="sp-tk__form" onSubmit={send}>
                <div className="sp-tk__step">
                    <p className="sp-tk__label"><span>1</span>Which rank?</p>
                    <div className="sp-tk__tiers" role="radiogroup" aria-label="Rank">
                        {TICKET_TIERS.map((t) => {
                            const c = ticketCents(t, t === 'star' ? months : 1, friend ? 0 : me?.cents ?? 0);
                            const have = c === null && !friend;
                            return (
                                <button key={t} type="button" role="radio" aria-checked={tier === t} disabled={have}
                                    className={cx('sp-tier', tier === t && 'is-on', have && 'is-have')} style={pillVars(t === 'star' ? { s: 1 } : { r: t })} onClick={() => setTier(t)}>
                                    <RankPill r={t} size="sm" />
                                    <b>{have ? 'You have it' : t === 'star' ? `${fmtCents(RANK_DEFS.star.cents)}/mo` : fmtCents(c ?? RANK_DEFS[t].cents)}</b>
                                    {!have && t !== 'star' && !friend && (me?.cents ?? 0) > 0 && c !== RANK_DEFS[t].cents && <small>to move up</small>}
                                </button>
                            );
                        })}
                    </div>
                    {tier === 'star' && (
                        <div className="sp-tk__months">
                            <span>How many months?</span>
                            <Seg label="Months" value={months} onChange={setMonths} options={Array.from({ length: MAX_TICKET_MONTHS }, (_, i) => ({ value: i + 1, label: `${i + 1}` }))} />
                        </div>
                    )}
                </div>
                <div className="sp-tk__step">
                    <p className="sp-tk__label"><span>2</span>Who's it for?</p>
                    <Seg label="Who it's for" value={friend ? 'friend' : 'me'} onChange={(v) => setFriend(v === 'friend')} options={[{ value: 'me', label: 'For me' }, { value: 'friend', label: <><Icon name="gift" /> For a friend</> }]} />
                    {friend && (
                        <div className="sp-tk__friend">
                            <input className="wk-input" maxLength={16} placeholder="Their username" value={forU} onChange={(e) => setForU(e.currentTarget.value)} aria-label="Your friend's username" autoComplete="off" />
                            <label className="sp-tk__anon"><Switch on={anon} onChange={setAnon} label="Gift as a kind stranger" /><span>Gift as a kind stranger (they won't see your name)</span></label>
                            <small>If they've given before, a rank they're close to may cost less. The ticket shows the exact amount.</small>
                        </div>
                    )}
                </div>
                <div className="sp-tk__step">
                    <p className="sp-tk__label"><span>3</span>When can you come by?</p>
                    <p className="sp-tk__hint">Come and find me at one of these times and places.</p>
                    {slots.length === 0 ? <p className="sp-tk__none"><Icon name="calendar" />No times are posted yet. Check back soon: you can make your ticket as soon as there's one.</p> : (
                        <div className="sp-slots" role="radiogroup" aria-label="When to meet">
                            {slots.map((x) => <SlotOpt key={x.id} s={x} on={slot === x.id} pick={() => setSlot(x.id)} />)}
                        </div>
                    )}
                </div>
                <div className="sp-tk__step">
                    <p className="sp-tk__label"><span>4</span>Anything I should know? <small>optional</small></p>
                    <textarea className="wk-input" rows={2} maxLength={MAX_TICKET_NOTE} placeholder="e.g. I'm the one in the red hoodie" value={note} onChange={(e) => setNote(e.currentTarget.value)} aria-label="Note" />
                </div>
                <div className="sp-tk__sum" style={pillVars(tier === 'star' ? { s: 1 } : { r: tier })}>
                    <div className="sp-tk__bring">
                        <span>Bring</span>
                        <b>{full ? '-' : friend && tier !== 'star' ? `up to ${fmtCents(amt)}` : fmtCents(amt)}</b>
                        <span>in cash for <b>{tierName(tier, months)}</b>{friend && forU.trim() ? <> for <b>{forU.trim()}</b></> : ''}</span>
                    </div>
                    <Button type="submit" tone="sun" icon="handHeart" disabled={busy || full || !slot || open >= MAX_OPEN_TICKETS}>
                        {open >= MAX_OPEN_TICKETS ? `${MAX_OPEN_TICKETS} tickets waiting` : !slots.length ? 'No times yet' : busy ? 'Making it…' : 'Make my ticket'}
                    </Button>
                </div>
                {err && <p className="sp-tk__err" role="alert"><Icon name="warning" />{err}</p>}
                <p className="sp-tk__fine"><Icon name="shieldCheck" />A ticket isn't a payment and nothing is charged. Nothing happens until the cash is in my hand, and you can cancel any time before that.</p>
            </form>
        </section>
    );
}

/** one of my tickets: what for, how much, when, and where it's at */
function TicketRow({ t, slots }: { t: TicketView; slots: MeetSlot[] }) {
    const app = useApp();
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [moving, setMoving] = useState(false);
    const act = async (a: { slot?: number; cancel?: boolean }) => {
        setBusy(true);
        const why = await changeTicket(app.net, t.id, a);
        setBusy(false); setSure(false); setMoving(false);
        if (why) toast(why, 2600);
    };
    const open = t.status === 'open';
    const late = open && t.slot && t.slot.end <= Date.now();
    return (
        <li className={cx('sp-ticket', `sp-ticket--${t.status}`)} style={pillVars(t.tier === 'star' ? { s: 1 } : { r: t.tier })}>
            <div className="sp-ticket__top">
                <RankPill r={t.tier} size="sm" />
                <b>{tierName(t.tier, t.months)}{t.for ? <> for {t.for}{t.anon ? ' (as a kind stranger)' : ''}</> : ''}</b>
                <span className="sp-ticket__amt">{fmtCents(t.cents)} cash</span>
                <span className={cx('sp-ticket__st', `is-${t.status}`)}>{t.status === 'open' ? 'Waiting to meet' : t.status === 'done' ? 'Paid · thank you!' : 'Cancelled'}</span>
            </div>
            <div className="sp-ticket__when">
                {open ? (
                    <>
                        <Icon name="calendar" />
                        {t.slot && !late ? <span><b>{slotWhen(t.slot)}</b> · {t.slot.place}</span>
                            : <span className="sp-ticket__pick">{late ? 'That time has passed. Pick another:' : 'That time was taken away. Pick another:'}</span>}
                        {t.slot && !late && !moving ? (
                            slots.length > 0 && <button type="button" className="sp-ticket__move" onClick={() => setMoving(true)}>Change time</button>
                        ) : (
                            <select className="wk-input sp-ticket__sel" value={t.slot && !late ? t.slot.id : 0} disabled={busy || !slots.length} onChange={(e) => { const v = Number(e.currentTarget.value); if (v) void act({ slot: v }); }} aria-label="Pick a time">
                                <option value={0} disabled>{slots.length ? 'Pick a time' : 'No times posted yet'}</option>
                                {slots.map((x) => <option key={x.id} value={x.id}>{slotWhen(x)} · {x.place}</option>)}
                            </select>
                        )}
                    </>
                ) : t.status === 'done' ? <><Icon name="check" /><span>Paid {dateOf(t.closed)}</span></> : <><Icon name="close" /><span>{t.why || 'Cancelled'}</span></>}
            </div>
            {t.note && <p className="sp-ticket__note">“{t.note}”</p>}
            <div className="sp-ticket__foot">
                <small>Ticket #{t.id} · made {dateOf(t.at)}</small>
                {open && (sure ? <span className="sp-ticket__sure">Cancel this ticket?
                    <Button size="sm" tone="berry" disabled={busy} onClick={() => void act({ cancel: true })}>Yes, cancel</Button>
                    <Button size="sm" tone="paper" onClick={() => setSure(false)}>Keep it</Button></span>
                    : <Button size="sm" tone="paper" icon="close" onClick={() => setSure(true)}>Cancel ticket</Button>)}
            </div>
        </li>
    );
}

/** my tickets, newest first */
function MyTickets({ tickets, slots }: { tickets: TicketView[]; slots: MeetSlot[] }) {
    if (!tickets.length) return null;
    const waiting = tickets.filter((t) => t.status === 'open').length;
    return (
        <section className="sp-mytk" id="sp-mytickets" aria-label="Your tickets">
            <h3 className="sp-h"><Icon name="idCard" />Your tickets {waiting > 0 && <span className="sp-h__n">{waiting} waiting</span>}</h3>
            <ul className="sp-tickets">{tickets.map((t) => <TicketRow key={t.id} t={t} slots={slots} />)}</ul>
        </section>
    );
}

/** everyone who's supported: MVP+ members and the highest ranks first */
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
                <TicketMaker me={me} slots={view?.slots ?? []} open={view?.tickets.filter((t) => t.status === 'open').length ?? 0} />
                {view && <MyTickets tickets={view.tickets} slots={view.slots} />}
                {mine && me && <MyPerks me={me} mine={mine} />}
                <Gifting />
                <Wall />
                <p className="sp-fair"><Icon name="shieldCheck" />Supporting never gives casino chips, luck or any edge in a game, and Wobux can't be bet at the casino, so Wobble Town stays fair for everyone.</p>
            </div>
        </SubScreen>
    );
}
