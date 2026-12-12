// Help: the controls as key caps (keyboard and touch), places to find, and the town tour again.

import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { hudStore, toast } from '../../state/hud';
import { gameStore } from '../../state/game';
import { uiStore } from '../store';
import type { IconName } from '../../icons/core';
import { Button, Icon, Key, Panel } from '../kit';
import { SubScreen } from './SubScreen';

const KEYS: [string, ReactNode][] = [
    ['Move', <><Key>W</Key><Key>A</Key><Key>S</Key><Key>D</Key></>],
    ['Jump', <><Key>Space</Key> hold to keep jumping</>],
    ['Skip chain', 'Tap jump as you land while running. The third hop goes farthest.'],
    ['Festival Dash', <><Key>R</Key> retry · <Key>X</Key> quit</>],
    ['Sprint', <>hold <Key>Shift</Key></>],
    ['Turn camera', <>right-drag · <Key>←</Key><Key>→</Key></>],
    ['Zoom', <>wheel · <Key>I</Key><Key>O</Key></>],
    ['Shift Lock', <>tap <Key>Ctrl</Key></>],
    ['Use, sit, play', <Key>E</Key>],
    ['Chat', <><Key>/</Key> or <Key>Enter</Key></>],
    ['Party chat', <><Key>Tab</Key> in chat, or /p message</>],
    ['Emotes', <><Key>1</Key>–<Key>5</Key> · /e wave</>],
    ['Games', <Key>G</Key>],
    ['People list', <Key>Tab</Key>],
    ['Ready up in a lobby', <Key>R</Key>],
    ['Pause', <Key>Esc</Key>],
    ['Gamepad', 'sticks · A jump · X use'],
];
const TOUCH: [string, string][] = [
    ['Move', 'Drag your left thumb on the left side'],
    ['Look around', 'Drag anywhere else · pinch to zoom'],
    ['Jump', 'The big arrow button'],
    ['Skip chain', 'Tap the arrow again on each landing while running'],
    ['Use, sit, play', 'The hand button, or tap the prompt'],
    ['Sprint', 'The run button'],
    ['Chat', 'The chat button at the top'],
    ['Pause', 'The menu button at the top'],
    ['Games and Locker', 'Open the pause menu'],
];

const PLACES: [IconName, 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang', string][] = [
    ['flag', 'tang', 'Festival Dash: find the arch on the northeast edge of the plaza. Choose Race and follow the orange gates to beat your best time.'],
    ['store', 'berry', 'The shops on the pink promenade (walk in through the doors)'], ['joystick', 'grape', 'The Pixel Arcade, and the Soccer Arcade by the courts'], ['flag', 'sky', 'The race track'],
    ['tree', 'leaf', 'The plaza, the fountain and the gardens'], ['house', 'sky', 'The Community Center, the domed hall in the middle of the shops: vote on ideas, read the news'], ['fire', 'tang', 'The obby, west of the plaza'], ['plane', 'sun', 'The airfield, east of the plaza'],
];

function Rows({ rows }: { rows: [string, ReactNode][] }) {
    return <div className="helpgrid">{rows.map(([a, b]) => <div key={a}><span>{a}</span><span>{b}</span></div>)}</div>;
}

export function Help() {
    const touch = useStore(hudStore, (s) => s.touch);
    const phase = useStore(gameStore, (s) => s.phase);
    const title = useStore(uiStore, (s) => s.title);
    const tour = !title && (
        <Button id="tourAgain" tone="sun" size="lg" icon="map" onClick={() => {
            if (phase !== 'town') { toast('Leave your game first'); return; }
            uiStore.setState({ menu: null, menuBack: false, tour: 0 });
        }}>Take the town tour again</Button>
    );
    const keyboard = <Panel ribbon="Keyboard and mouse" icon="keyboard" tone="sky"><Rows rows={KEYS} /></Panel>;
    const thumbs = <Panel ribbon="Touch" icon="tap" tone="leaf"><Rows rows={TOUCH} /></Panel>;
    return (
        <SubScreen tab="help" foot={tour || undefined}>
            <div className="helpcols">
                {touch ? <>{thumbs}{keyboard}</> : <>{keyboard}{thumbs}</>}
                <Panel ribbon="Places to find" icon="map" tone="tang" className="helpplaces">
                    <ul>{PLACES.map(([i, tone, text]) => <li key={text}><Icon name={i} tone={tone} />{text}</li>)}</ul>
                </Panel>
            </div>
        </SubScreen>
    );
}
