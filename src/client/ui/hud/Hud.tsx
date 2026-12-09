// The town HUD: the round menu and chat buttons with the online pill (top left) and your Wobux under them, the clock (top centre), the people
// box and the column of big tile buttons (top right: Games, Locker, Vehicles, Emotes), the chat (bottom left), the use
// prompt, stamina, the vehicle HUD and the notices. Hidden while a match draws its own.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore, toast } from '../../state/hud';
import { gameStore } from '../../state/game';
import { CAR_COLORS } from '../../town/town';
import { EMOTES } from '../../engine';
import type { IconName } from '../../icons/core';
import { uiStore, ui, type TourHi } from '../store';
import { useApp } from '../app';
import { Button, Icon, Panel, cx } from '../kit';
import { Chat } from '../chat/Chat';
import { Banners, Clock, CreditsPill, Fps, NetChip, Prompt, Stamina } from './bits';
import { casinoStore } from '../../state/casino';
import { creditStore } from '../../state/credits';
import { PeopleBox } from './PeopleBox';
import { VehicleHud } from './Vehicle';
import { WobuxChip } from '../common/Wobux';

const EMOTE_ICON: Record<string, IconName> = { wave: 'wave', dance: 'music', cheer: 'cheer', point: 'point', laugh: 'wink' };

function TopBar() {
    const unread = useStore(uiStore, (s) => s.unread);
    const shown = useStore(uiStore, (s) => s.chatShown);
    const hi = useStore(uiStore, (s) => s.tourHi);
    const touch = useStore(hudStore, (s) => s.touch);
    const toggleChat = () => {
        const s = uiStore.getState();
        if (touch) { if (s.chatOpen || s.chatShown) uiStore.setState({ chatShown: false, chatOpen: false }); else ui.openChat(); }
        else uiStore.setState({ chatShown: !s.chatShown, unread: 0 });
    };
    return (
        <div id="topbar">
            <Button id="menuBtn" round tone="paper" className={cx('wt-roundbtn', hi === 'menu' && 'tourHi')} onClick={() => ui.openMenu('pause')} aria-label="Menu" title="Menu (Esc)">
                <Icon name="menu" tone="ink" />
            </Button>
            <Button id="chatBtn" round tone={shown ? 'sky' : 'paper'} className="wt-roundbtn" onClick={toggleChat} aria-label={shown ? 'Hide chat' : 'Chat'} title="Chat (/)" aria-pressed={shown}
                badge={unread > 0 && !shown ? (unread > 9 ? '9+' : unread) : null}>
                <Icon name="chat" tone={shown ? undefined : 'ink'} />
            </Button>
            <NetChip />
        </div>
    );
}

function Tile({ id, hi, label, icon, tone, onClick, on }: { id: string; hi: TourHi; label: string; icon: IconName; tone: 'sun' | 'leaf' | 'berry' | 'grape'; onClick: () => void; on?: boolean }) {
    const cur = useStore(uiStore, (s) => s.tourHi);
    return (
        <Button id={id} tile tone={tone} icon={icon} className={cx('sidebtn', cur === hi && hi && 'tourHi')} onClick={onClick} title={label} on={on} aria-expanded={on}>
            <span className="sidebtn__label">{label}</span>
        </Button>
    );
}

type Pop = 'car' | 'emote' | null;

/** pick a colour and a car of your own appears in front of you */
function CarPop({ close }: { close: () => void }) {
    const { town } = useApp();
    const spawn = (color: string) => {
        if (gameStore.getState().phase !== 'town') { toast('Not during a game · leave it first (Esc, then Leave)', 2200); return; }
        if (!town.spawnCar(color)) { toast('Can\'t spawn a car right now · wait until you\'re back on your feet', 2200); return; }
        close();
    };
    return (
        <Panel className="pop" id="popCar" role="menu" aria-label="Spawn a car" ribbon="Spawn a car" icon="car" tone="berry">
            <div className="pop__grid">
                {CAR_COLORS.map(([n, c]) => (
                    <button type="button" role="menuitem" className="wk-btn wk-btn--sm wk-btn--paper" key={c} data-color={c} onClick={() => spawn(c)}><span className="pop__swatch" style={{ background: c }} />{n}</button>
                ))}
            </div>
        </Panel>
    );
}

function EmotePop({ close }: { close: () => void }) {
    const { town } = useApp();
    return (
        <Panel className="pop" id="popEmote" role="menu" aria-label="Emotes" ribbon="Emotes" icon="cheer" tone="grape">
            <div className="pop__grid">
                {EMOTES.map((e, i) => (
                    <button type="button" role="menuitem" className="wk-btn wk-btn--sm wk-btn--paper" key={e} onClick={() => { town.playEmote(e); close(); }}>
                        <Icon name={EMOTE_ICON[e] ?? 'emote'} tone="grape" /> {e[0]!.toUpperCase() + e.slice(1)}<kbd className="wk-key wk-key--sm wt-keyhint">{i + 1}</kbd>
                    </button>
                ))}
            </div>
        </Panel>
    );
}

function Side() {
    const [pop, setPop] = useState<Pop>(null);
    const toggle = (p: Pop) => setPop((v) => (v === p ? null : p));
    // a menu opening (or the tour) closes the pop-ups
    const menu = useStore(uiStore, (s) => s.menu);
    useEffect(() => { if (menu) setPop(null); }, [menu]);
    return (
        <>
            <div id="side">
                <Tile id="sbGames" hi="games" label="Games" icon="games" tone="sun" onClick={() => { setPop(null); ui.openMenu('games'); }} />
                <Tile id="sbAvatar" hi="avatar" label="Locker" icon="locker" tone="leaf" onClick={() => { setPop(null); ui.openMenu('avatar'); }} />
                <Tile id="sbCar" hi={null} label="Vehicles" icon="car" tone="berry" on={pop === 'car'} onClick={() => toggle('car')} />
                <Tile id="sbEmote" hi={null} label="Emotes" icon="cheer" tone="grape" on={pop === 'emote'} onClick={() => toggle('emote')} />
            </div>
            {pop === 'car' && <CarPop close={() => setPop(null)} />}
            {pop === 'emote' && <EmotePop close={() => setPop(null)} />}
        </>
    );
}

/** under: a lobby screen covers it (the HUD stays in place, inert, and the chat moves into the lobby) */
/** the casino's tables, whose HUDs need the room: while sitting at one the tiles and the people box go (nothing on them works
 * from a chair anyway) and the chat folds away (the chat button brings it back) */
const AT_TABLE = new Set<string>(['blackjack', 'poker', 'roulette', 'cards']);

export function TownHud({ under = false }: { under?: boolean }) {
    const touch = useStore(hudStore, (s) => s.touch);
    const inside = useStore(casinoStore, (s) => s.inside), credited = useStore(creditStore, (s) => s.ready);
    const inCasino = inside && credited;
    const atTable = useStore(gameStore, (s) => s.phase === 'playing' && !!s.g && AT_TABLE.has(s.g));
    useEffect(() => {
        if (!atTable) return;
        const was = uiStore.getState().chatShown;
        if (was) uiStore.setState({ chatShown: false });
        return () => { if (was && !uiStore.getState().chatShown) uiStore.setState({ chatShown: true }); };
    }, [atTable]);
    return (
        <div id="hud" className={cx('wk', touch && 'touch', under && 'under', atTable && 'at-table')} inert={under}>
            <TopBar />
            {/* a table keeps the top of the screen for itself (each shows your credits there): only Menu and Chat stay */}
            {!atTable && <WobuxChip id="wobuxChip" />}
            {!atTable && inCasino && <CreditsPill />}
            {!atTable && <Clock />}
            {!under && <Chat />}
            {!atTable && <PeopleBox />}
            {!atTable && <Side />}
            <Prompt />
            <Stamina />
            <VehicleHud />
            <Fps />
            <Banners />
        </div>
    );
}
