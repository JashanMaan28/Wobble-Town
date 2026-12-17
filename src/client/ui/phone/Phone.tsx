// The phone: one slot on a hotbar at the bottom of the screen (or P) takes it out, your character holds it up, and its
// screen slides in at the bottom right. Its apps are what the old column of HUD buttons did (Games, Locker, Vehicles,
// Emotes) and more: the Map, the daily Rewards, Friends, Trophies and the rest of the menus. Apps that are lists of
// buttons (Cars, Emotes, Map, Rewards) open on the phone itself; the others open their full-screen menu.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { phone, phoneStore, type PhoneApp } from '../../state/phone';
import { gameStore } from '../../state/game';
import { sessionStore } from '../../state/session';
import { accountStore } from '../../state/account';
import { toast } from '../../state/hud';
import { CAR_COLORS } from '../../town/town';
import { CARS, isCarId } from '../../games/kart/cars';
import { parseGarage, SAVE_KEY } from '../../games/kart/garage';
import { loadCarModels } from '../../games/kart/carModels';
import { EMOTES } from '../../engine';
import type { IconName } from '../../icons/core';
import { ui, uiStore, type Tab } from '../store';
import { useApp } from '../app';
import { Button, Dialog, Icon, cx } from '../kit';
import { MapApp } from './MapApp';
import { claimReward, rewardStore, loadReward, untilText } from './reward';
import { DAILY_REWARDS } from '../../../shared/reward';
import { WobuxIcon } from '../common/Wobux';
import { keyCap, useKeyCap } from '../common/keys';
import gift from '@phosphor-icons/core/fill/gift-fill.svg?raw';
import { track } from '../../analytics';
import { adminStore, openAdmin } from '../admin/admin';
import { openPass } from '../../state/pass';
import './phone.css';

type Tone = 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang' | 'ink';
interface AppDef { id: string; name: string; icon: IconName | { raw: string }; tone: Tone; app?: PhoneApp; menu?: Tab }

const APPS: AppDef[] = [
    { id: 'games', name: 'Games', icon: 'games', tone: 'sun', menu: 'games' },
    { id: 'locker', name: 'Locker', icon: 'locker', tone: 'leaf', menu: 'avatar' },
    { id: 'cars', name: 'Cars', icon: 'car', tone: 'berry', app: 'cars' },
    { id: 'emotes', name: 'Emotes', icon: 'cheer', tone: 'grape', app: 'emotes' },
    { id: 'map', name: 'Map', icon: 'map', tone: 'sky', app: 'map' },
    { id: 'rewards', name: 'Rewards', icon: { raw: gift }, tone: 'tang', app: 'rewards' },
    { id: 'pass', name: 'Pass', icon: 'starFour', tone: 'grape' },
    { id: 'friends', name: 'Friends', icon: 'friends', tone: 'berry', menu: 'friends' },
    { id: 'lb', name: 'Trophies', icon: 'trophy', tone: 'sun', menu: 'lb' },
    { id: 'community', name: 'Community', icon: 'house', tone: 'sky', menu: 'community' },
    { id: 'people', name: 'People', icon: 'people', tone: 'tang', menu: 'people' },
    { id: 'settings', name: 'Settings', icon: 'settings', tone: 'ink', menu: 'settings' },
    { id: 'help', name: 'Help', icon: 'help', tone: 'leaf', menu: 'help' },
];
/** only for admins (an admin account is admin as soon as it logs in): opens the admin panel, no password to type */
const ADMIN_APP: AppDef = { id: 'admin', name: 'Admin', icon: 'shield', tone: 'ink' };
const TITLE: Record<PhoneApp, string> = { cars: 'Cars', emotes: 'Emotes', map: 'Map', rewards: 'Daily Rewards' };

const appIcon = (a: AppDef) => (typeof a.icon === 'string' ? <Icon name={a.icon} /> : <Icon raw={a.icon.raw} />);

/** a reward is waiting today */
const useRewardWaiting = () => useStore(rewardStore, (s) => !!s.v && !s.v.claimed);

/** the hotbar: the phone's slot (the town HUD shows it at the bottom middle) */
export function PhoneHotbar() {
    const app = useApp();
    const out = useStore(phoneStore, (s) => s.out);
    const hi = useStore(uiStore, (s) => s.tourHi === 'games' || s.tourHi === 'avatar');
    const waiting = useRewardWaiting();
    const phoneKey = useKeyCap('phone');
    // read my daily reward when I log in (and pop its card up if one's waiting)
    const user = useStore(accountStore, (s) => s.acct?.u ?? '');
    useEffect(() => { void loadReward(app, true); }, [app, user]);
    return (
        <div id="hotbar" className="ph-bar" role="toolbar" aria-label="Hotbar">
            <button type="button" id="phoneSlot" className={cx('ph-slot', out && 'is-on', hi && 'tourHi')} onClick={() => phone.toggle()}
                aria-pressed={out} aria-label={out ? 'Put the phone away' : 'Take out your phone'} title={phoneKey === '—' ? 'Phone' : `Phone (${phoneKey})`}>
                {phoneKey !== '—' && <span className="ph-slot__key wt-keyhint" aria-hidden="true">{phoneKey}</span>}
                <Icon name="phone" />
                <span className="ph-slot__label">Phone</span>
                {waiting && <span className="wk-badge ph-slot__badge" aria-label="A reward is waiting">!</span>}
            </button>
        </div>
    );
}

/** the phone's screen, while it's out */
export function PhoneScreen() {
    const out = useStore(phoneStore, (s) => s.out);
    const cur = useStore(phoneStore, (s) => s.app);
    if (!out) return null;
    return (
        <div id="phone" className="ph" role="dialog" aria-label="Phone">
            <div className="ph__body">
                <div className="ph__notch" aria-hidden="true" />
                <div className="ph__screen">
                    <StatusBar />
                    {cur ? (
                        <div className="ph-app" data-app={cur}>
                            <header className="ph-app__head">
                                <button type="button" className="ph-app__back" onClick={() => phone.home()} aria-label="Back to the home screen"><Icon name="caretLeft" /></button>
                                <h3>{TITLE[cur]}</h3>
                            </header>
                            <div className="ph-app__body">
                                {cur === 'cars' && <CarsApp />}
                                {cur === 'emotes' && <EmotesApp />}
                                {cur === 'map' && <MapApp />}
                                {cur === 'rewards' && <RewardsApp />}
                            </div>
                        </div>
                    ) : <Home />}
                    <button type="button" className="ph__home" onClick={() => (cur ? phone.home() : phone.away())} aria-label={cur ? 'Home' : 'Put the phone away'} title={cur ? 'Home' : 'Put away (P)'} />
                </div>
            </div>
        </div>
    );
}

function StatusBar() {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
    const online = useStore(sessionStore, (s) => s.status === 'on');
    const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return (
        <div className="ph-status" aria-hidden="true">
            <b>{time}</b>
            <span className="ph-status__r">
                <Icon name={online ? 'wifi' : 'wifiOff'} />
                <i className="ph-status__bat"><i /></i>
            </span>
        </div>
    );
}

function Home() {
    const waiting = useRewardWaiting();
    const name = useStore(accountStore, (s) => s.acct?.u ?? '');
    const admin = useStore(adminStore, (s) => s.on);
    const apps = admin ? [...APPS, ADMIN_APP] : APPS;
    const open = (a: AppDef) => {
        if (a === ADMIN_APP) { phone.away(); openAdmin(); return; }
        if (a.id === 'pass') { phone.away(); openPass(); return; }
        if (a.app) { phone.open(a.app); return; }
        if (a.menu) {
            if (gameStore.getState().phase !== 'town' && a.menu === 'games') { toast('Leave your game first (Esc, then Leave)', 2200); return; }
            ui.openMenu(a.menu);
        }
    };
    return (
        <div className="ph-home">
            <div className="ph-home__hello">
                <b>Wobble Phone</b>
                <span>{name ? `Hi, ${name}!` : 'Hi there!'}</span>
            </div>
            <div className="ph-home__grid">
                {apps.map((a) => (
                    <button type="button" key={a.id} id={'app-' + a.id} className="ph-icon" onClick={() => open(a)}>
                        <span className={cx('ph-icon__tile', `ph-tone--${a.tone}`)}>{appIcon(a)}{a.id === 'rewards' && waiting && <span className="wk-badge">!</span>}</span>
                        <span className="ph-icon__name">{a.name}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

const MODEL_KEY = 'wobbleTown.townCar.v1';

/** the town car, or any car you own in your Wobble Kart garage (those seat the driver only) */
function CarsApp() {
    const { town, net } = useApp();
    useStore(accountStore);   // a login brings another garage
    const owned: readonly string[] = parseGarage(net.accounts.load(`wobbleTown.kart.${SAVE_KEY}`)).owned;
    const [model, setModel] = useState<string>(() => { const m = localStorage.getItem(MODEL_KEY) ?? ''; return isCarId(m) ? m : ''; });
    const pick = model && owned.includes(model) ? model : '';
    useEffect(() => { if (pick) void loadCarModels(); }, [pick]);
    const choose = (m: string) => { setModel(m); try { localStorage.setItem(MODEL_KEY, m); } catch { /* private mode */ } };
    const spawn = (color: string) => {
        if (gameStore.getState().phase !== 'town') { toast('Not during a game · leave it first (Esc, then Leave)', 2200); return; }
        if (!town.spawnCar(color, pick || null)) { toast('Can\'t spawn a car right now · wait until you\'re back on your feet', 2200); return; }
        track('car_spawned', { model: pick || 'basic', color });
        phone.away();
    };
    return (
        <>
            <p className="ph-app__lead">Pick a car and a colour: it appears in front of you. Get in with E. Win races in Wobble Kart to buy more cars.</p>
            <div className="ph-cars" id="phoneCarModels">
                <button type="button" className={cx('ph-car', !pick && 'on')} data-model="" onClick={() => choose('')}>
                    <b>Town car</b><small>Seats 4</small>
                </button>
                {CARS.map((c) => {
                    const have = owned.includes(c.id);
                    return (
                        <button type="button" key={c.id} data-model={c.id} className={cx('ph-car', pick === c.id && 'on', !have && 'locked')} disabled={!have}
                            title={have ? c.kind : `Buy it in the Wobble Kart garage (${c.price} coins)`} onClick={() => choose(c.id)}>
                            <b>{c.name}</b><small>{have ? c.kind : <><Icon name="lock" /> {c.price} coins</>}</small>
                        </button>
                    );
                })}
            </div>
            <div className="ph-list ph-list--2" id="phoneCars">
                {CAR_COLORS.map(([n, c]) => (
                    <button type="button" key={c} data-color={c} className="ph-row" onClick={() => spawn(c)}><span className="pop__swatch" style={{ background: c }} />{n}</button>
                ))}
            </div>
        </>
    );
}

const EMOTE_ICON: Record<string, IconName> = { wave: 'wave', dance: 'music', cheer: 'cheer', point: 'point', laugh: 'wink' };
function EmotesApp() {
    const { town } = useApp();
    return (
        <div className="ph-list" id="phoneEmotes">
            {EMOTES.map((e, i) => (
                <button type="button" key={e} className="ph-row" onClick={() => { town.playEmote(e); phone.away(); }}>
                    <Icon name={EMOTE_ICON[e] ?? 'emote'} tone="grape" /> {e[0]!.toUpperCase() + e.slice(1)}{keyCap('emote' + (i + 1)) !== '—' && <kbd className="wk-key wk-key--sm wt-keyhint">{keyCap('emote' + (i + 1))}</kbd>}
                </button>
            ))}
        </div>
    );
}

/** the seven days of the streak, today's lit up */
function Days({ day, claimed, x = 1 }: { day: number; claimed: boolean; x?: number }) {
    return (
        <ol className="ph-days">
            {DAILY_REWARDS.map((w, i) => {
                const n = i + 1, done = n < day || (n === day && claimed), today = n === day && !claimed;
                return (
                    <li key={n} className={cx(done && 'done', today && 'today', n === DAILY_REWARDS.length && 'big')}>
                        <small>Day {n}</small>
                        <WobuxIcon sparkle={n === DAILY_REWARDS.length} />
                        <b>{w * x}</b>
                        {done && <span className="ph-days__tick"><Icon name="check" /></span>}
                    </li>
                );
            })}
        </ol>
    );
}

function RewardBody({ after }: { after?: () => void }) {
    const app = useApp();
    const v = useStore(rewardStore, (s) => s.v);
    const busy = useStore(rewardStore, (s) => s.busy);
    const acct = useStore(accountStore, (s) => s.acct);
    useEffect(() => { void loadReward(app, false); }, [app]);
    if (!acct) return (
        <div className="ph-reward">
            <p className="ph-app__lead">Log in every day for free Wobux: {DAILY_REWARDS[0]} a day, and {DAILY_REWARDS[DAILY_REWARDS.length - 1]} on day {DAILY_REWARDS.length}. Rewards live on your account.</p>
            <Button tone="sun" wide onClick={() => { ui.openMenu('account'); after?.(); }}>Make a free account</Button>
        </div>
    );
    if (!v) return <p className="ph-app__lead">Checking your streak…</p>;
    const claim = async () => {
        const e = await claimReward(app);
        if (e) { toast(e, 2400); return; }
        const got = rewardStore.getState().got;
        app.engine.sound.spawn();
        toast(`+${got} Wobux! See you tomorrow`, 2600);
        after?.();
    };
    return (
        <div className="ph-reward">
            <p className="ph-app__lead">{v.claimed ? `Collected! The next one is in ${untilText(v.next)}.` : `Day ${v.day} of your streak: collect it before the day ends. Miss a day and it starts again.`}</p>
            {(v.x ?? 1) > 1 && <p className="ph-x2"><Icon name="crown" /> Supporter bonus: every day's reward is doubled</p>}
            <Days day={v.day} claimed={v.claimed} x={v.x ?? 1} />
            <Button tone="sun" size="lg" wide disabled={v.claimed || busy} onClick={() => void claim()}>
                {v.claimed ? 'Come back tomorrow' : `Collect ${DAILY_REWARDS[v.day - 1]! * (v.x ?? 1)} Wobux`}
            </Button>
        </div>
    );
}

function RewardsApp() { return <RewardBody />; }

/** the card that pops up once a day when a reward is waiting */
export function DailyPopup() {
    const popup = useStore(rewardStore, (s) => s.popup);
    const title = useStore(uiStore, (s) => s.title || !!s.menu || s.tour !== null);
    if (!popup || title) return null;
    const close = () => rewardStore.setState({ popup: false });
    return (
        <Dialog id="dailyPop" className="ph-daily" label="Daily reward" title="Daily Reward" icon={<Icon raw={gift} />} tone="tang" onClose={close}>
            <RewardBody after={close} />
        </Dialog>
    );
}

