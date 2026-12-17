// The town HUD, kept to the corners so the town and your character have the middle: the round menu and chat buttons with
// the online pill (top left) and your Wobux under them, a slim clock (top centre), the people box (top right, only when
// someone else is online), the hotbar with the phone (bottom middle; the phone's apps are Games, Locker, Cars, Emotes,
// the Map and the rest, see ui/phone), the chat (bottom left), the use prompt, stamina, the vehicle HUD, the Wobble RNG
// roll bar (bottom right, see ui/rng) and the notices.
// Hidden while a match draws its own. The look (dark glass, white type, mint for the thing to do): styles/ui-hud.css.

import { useEffect } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { gameStore } from '../../state/game';
import { uiStore, ui } from '../store';
import { Button, Icon, cx } from '../kit';
import { Chat } from '../chat/Chat';
import { PassButton } from '../pass/PassButton';
import { Banners, Clock, CreditsPill, Fps, NetChip, Prompt, Stamina } from './bits';
import { casinoStore } from '../../state/casino';
import { creditStore } from '../../state/credits';
import { PeopleBox } from './PeopleBox';
import { VehicleHud } from './Vehicle';
import { TrialHud } from './Trial';
import { RngHud } from '../rng/RngHud';
import { WobuxChip } from '../common/Wobux';
import { PhoneHotbar, PhoneScreen } from '../phone/Phone';
import { RainHud } from './RainHud';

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
            <Button id="menuBtn" square tone="plate" className={cx('wt-roundbtn', hi === 'menu' && 'tourHi')} onClick={() => ui.openMenu('pause')} aria-label="Menu" title="Menu (Esc)">
                <Icon name="menu" tone="flat" />
            </Button>
            <Button id="chatBtn" square tone="plate" className={cx('wt-roundbtn', shown && 'is-on')} onClick={toggleChat} aria-label={shown ? 'Hide chat' : 'Chat'} title="Chat (/)" aria-pressed={shown}
                badge={unread > 0 && !shown ? (unread > 9 ? '9+' : unread) : null}>
                <Icon name="chat" tone="flat" />
            </Button>
            <NetChip />
        </div>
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
            {!atTable && !under && <PassButton low={inCasino} />}
            {!atTable && <Clock />}
            {!under && <Chat />}
            {!atTable && <PeopleBox />}
            {!atTable && <PhoneHotbar />}
            {!atTable && <PhoneScreen />}
            <Prompt />
            <Stamina />
            <VehicleHud />
            {/* the Festival Dash (town/trial): only by its arch, while racing, or with a result up */}
            {!atTable && !under && <TrialHud />}
            {/* Wobble RNG (town/rng): the roll bar once you've used the Lucky Shrine, a rare roll's moment, big rolls in town */}
            {!atTable && !under && <RngHud />}
            {/* a Wobux rain an admin started: its banner, and "+N" for the coins I grab */}
            {!under && <RainHud />}
            <Fps />
            <Banners />
        </div>
    );
}
