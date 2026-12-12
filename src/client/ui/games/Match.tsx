// While a match loads or runs, in the Afterglow look (styles/ui-games.css): the loading screen (the game's picture
// large, its name, a tip), the game's own HUD over the canvas, the pause screen (Esc), and why a match couldn't start.

import { useMemo } from 'react';
import { useStore } from 'zustand';
import { gameStore } from '../../state/game';
import { hudStore } from '../../state/hud';
import { GAMES } from '../../../shared/games';
import { gameDef } from '../../games/registry';
import { useApp } from '../app';
import { uiStore, ui } from '../store';
import { Button, Icon, Screen, cx } from '../kit';
import { Controls } from './bits';
import { gameArt, gameIcon, gameTone } from './meta';

const TIPS = [
    'Press Esc any time to pause, change settings or leave.',
    'Friends in your party play on your team.',
    'Ready up in a lobby with R: when everyone is ready, it starts by itself.',
    'Bots fill the empty spots, so you can always play.',
    'Wins show up on the leaderboards when you have an account.',
];

export function Loading() {
    const g = useStore(gameStore, (s) => s.g);
    const touch = useStore(hudStore, (s) => s.touch);
    const def = g ? gameDef(g) : null;
    // a tip: one of the game's own controls, or a general one
    const tip = useMemo(() => {
        const own = (def?.controls ?? []).map(([what, keys, tap]) => {
            const k = touch ? tap : keys;
            return k ? `${what}: ${k}` : what;
        }).filter((t) => t.length < 120);
        const all = [...own, ...TIPS];
        return all[Math.floor(Math.random() * all.length)]!;
    }, [def, touch]);
    const tone = g ? gameTone(g) : 'sky';
    return (
        <div className={cx('wk loading ag', `gm--${tone}`, `ag-hue--${tone}`)} role="status" aria-live="polite">
            {g && <div className="ld-glow" style={{ backgroundImage: `url(${gameArt(g)})` }} aria-hidden="true" />}
            <div className="ldbox">
                {g && <div className="ld-art" style={{ backgroundImage: `url(${gameArt(g)})` }} aria-hidden="true" />}
                <div className="ldbox__side">
                    {g && (
                        <div className="ldbox__name">
                            <span className="ldbox__icon" aria-hidden="true"><Icon raw={gameIcon(g)} /></span>
                            <h2 className="ldbox__title">{GAMES[g].name}</h2>
                        </div>
                    )}
                    <div className="ldbox__wait"><span className="ld-bar" aria-hidden="true"><i /></span><b>Loading</b></div>
                    <p className="ldbox__tip"><span className="ldbox__tipk">Tip</span>{tip}</p>
                </div>
            </div>
        </div>
    );
}

/** the running match's HUD (gameStore.Hud), drawn over the canvas */
export function GameHud() {
    const Hud = useStore(gameStore, (s) => s.Hud);
    return Hud ? <div id="gameHud"><Hud /></div> : null;
}

/** Esc during a match */
export function Pause() {
    const app = useApp();
    const g = useStore(gameStore, (s) => s.g);
    const watching = useStore(gameStore, (s) => s.watching);
    const online = useStore(gameStore, (s) => s.online);
    const def = g ? gameDef(g) : null;
    const close = () => uiStore.setState({ pause: false });
    const tone = g ? gameTone(g) : 'sky';
    return (
        <Screen className={cx('mpause ag', `gm--${tone}`)} label="Paused" title={watching ? 'Watching' : 'Paused'}
            icon={g ? <span className={cx('lobby__icon', `ag-hue--${tone}`)}><Icon raw={gameIcon(g)} /></span> : 'pause'}>
            <div className={cx('ps ps--match', !(def && !watching) && 'ps--solo')}>
                <div className="ps-main">
                    {g && (
                        <div className="mpause__art" style={{ backgroundImage: `url(${gameArt(g)})` }}>
                            <span className="mpause__name">{GAMES[g].name}</span>
                        </div>
                    )}
                    <p className="mpause__say">
                        <Icon name={watching ? 'watch' : online ? 'globe' : 'pause'} />
                        {watching ? 'You\'re watching this match.' : online ? 'Online matches keep going while you\'re here.' : 'The game is paused.'}
                    </p>
                    <Button id="pResume" tone="leaf" size="xl" wide icon="play" keyHint="Esc" onClick={close} autoFocus>Resume</Button>
                    <div className="mpause__row">
                        <Button id="pSettings" tone="paper" size="lg" wide icon="settings" onClick={() => ui.openMenu('settings')}>Settings</Button>
                        <Button id="pLeave" tone="berry" size="lg" wide icon="leave" onClick={() => { uiStore.setState({ pause: false }); app.games.leave(); }}>{watching ? 'Stop watching' : 'Leave match'}</Button>
                    </div>
                </div>
                {def && !watching && <Controls def={def} />}
            </div>
        </Screen>
    );
}

export function MatchError() {
    const err = useStore(gameStore, (s) => s.error);
    if (!err) return null;
    // not in the way: a card at the bottom, the game stays playable
    return (
        <div className="wk mterr ag" role="alert">
            <span className="mterr__icon" aria-hidden="true"><Icon name="warning" /></span>
            <span className="mterr__text"><b>That didn't work</b>{err}</span>
            <Button tone="leaf" size="sm" onClick={() => gameStore.setState({ error: '' })} aria-label="Dismiss">OK</Button>
        </div>
    );
}
