// Every layer of the UI, in the order they stack: the town HUD (or the match's HUD), notices, the lobby, the casino and
// Wobble RNG panels, the in-match pause, the main menu, the full-screen menus, inspect, the Wobux panel, admin, the tour,
// toasts on top.

import { lazy, Suspense } from 'react';
import { useStore } from 'zustand';
import { gameStore } from '../state/game';
import { gameDef } from '../games/registry';
import { uiStore } from './store';
import { TownHud } from './hud/Hud';
import { Toasts } from './hud/bits';
import { Notes } from './hud/Notes';
import { MainMenu } from './title/MainMenu';
import { Menu } from './menu/Menu';
import { Lobby } from './games/Lobby';
import { GameHud, Loading, MatchError, Pause } from './games/Match';
import { AdminLogin, AdminPanel } from './admin/AdminPanel';
import { PowersHud } from './admin/PowersHud';
import { powersStore } from '../state/powers';
import { Tour } from './tour/Tour';
import { Button, Dialog } from './kit';
import { Inspect } from './social/Inspect';
import { casinoStore } from '../state/casino';
import { rngStore } from '../state/rng';
import { RngPanel } from './rng/RngPanel';

const CasinoLayer = lazy(() => import('./casino/Casino'));
import { WobuxInfo } from './common/Wobux';
import { DailyPopup } from './phone/Phone';
import { Moments, PresentReveal, Thanks } from './support/Moments';
import { JobBoard, JobTracker } from './jobs/Jobs';
import { PassScreen } from './pass/Pass';

/** kicked or banned */
function Boot() {
    const boot = useStore(uiStore, (s) => s.boot)!;
    const ok = () => uiStore.setState({ boot: null });
    return (
        <Dialog className="xboot" label={boot.title} title={boot.title} icon="ban" tone="berry" onClose={ok}>
            <p className="xboot__text">{boot.text}</p>
            <Button tone="sun" size="lg" wide onClick={ok} autoFocus>OK</Button>
        </Dialog>
    );
}

export function Root() {
    const title = useStore(uiStore, (s) => s.title);
    const menu = useStore(uiStore, (s) => s.menu);
    const pause = useStore(uiStore, (s) => s.pause);
    const admin = useStore(uiStore, (s) => s.admin);
    const tour = useStore(uiStore, (s) => s.tour);
    const boot = useStore(uiStore, (s) => s.boot);
    const inspect = useStore(uiStore, (s) => s.inspect);
    const wobux = useStore(uiStore, (s) => s.wobux);
    const thanks = useStore(uiStore, (s) => s.supThanks);
    const phase = useStore(gameStore, (s) => s.phase);
    const g = useStore(gameStore, (s) => s.g);
    const lobby = useStore(gameStore, (s) => s.lobby);
    const casino = useStore(casinoStore, (s) => !!s.panel);
    const rng = useStore(rngStore, (s) => !!s.panel);
    // an admin hid the HUD (screenshots): only menus and dialogs still show
    const bare = useStore(powersStore, (s) => s.on && s.hideHud);
    const playing = phase === 'playing';
    // a game played inside the town keeps the town HUD; any other match draws only its own. Full-screen menus hide it.
    // Under a lobby it stays (inert, covered by the lobby screen, its chat docked in the lobby instead).
    const townHud = !bare && !title && tour === null && !menu && (!playing || !!(g && gameDef(g)?.inTown));
    return (
        <>
            {townHud && <TownHud under={!!lobby && !playing} />}
            {playing && !bare && <GameHud />}
            {!title && !bare && <Notes />}
            {!title && !bare && !menu && <PowersHud />}
            <MatchError />
            {phase === 'loading' && <Loading />}
            {lobby && !playing && <Lobby />}
            {casino && !title && !menu && <Suspense fallback={null}><CasinoLayer /></Suspense>}
            {rng && !title && !menu && phase === 'town' && !lobby && <RngPanel />}
            {pause && playing && <Pause />}
            {title && !menu && <MainMenu />}
            {menu && <Menu />}
            {inspect && !title && <Inspect />}
            {wobux && !(title && !menu) && <WobuxInfo />}
            {!title && !bare && phase === 'town' && <DailyPopup />}
            {admin === 'login' && <AdminLogin />}
            {admin === 'panel' && <AdminPanel />}
            {tour !== null && !title && <Tour />}
            {boot && <Boot />}
            {!title && <Moments />}
            {thanks && !title && <Thanks />}
            {!title && <PresentReveal />}
            {!title && <JobBoard />}
            {!title && <JobTracker />}
            {!title && <PassScreen />}
            <Toasts />
        </>
    );
}
