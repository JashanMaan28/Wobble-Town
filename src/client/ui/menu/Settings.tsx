// Settings: every setting in the settings store, as chunky switches, segmented choices and sliders, in three groups,
// and the player's keys under them (Keybinds.tsx).
// Saved in this browser as you change them.

import { useId, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { settingsStore, type Settings } from '../../state/settings';
import { hudStore } from '../../state/hud';
import { useApp } from '../app';
import { Panel, Seg, Slider, Switch } from '../kit';
import { SubScreen } from './SubScreen';
import { KeybindsPanel } from './Keybinds';
import { useKeyCap } from '../common/keys';

/** one setting: its name and a hint on the left, the control on the right */
function Row({ title, hint, children }: { title: string; hint?: string; children: (labelId: string) => ReactNode }) {
    const id = useId();
    return (
        <div className="setrow">
            <div className="setrow__text"><span id={id} className="setrow__name">{title}</span>{hint && <small>{hint}</small>}</div>
            <div className="setrow__ctl">{children(id)}</div>
        </div>
    );
}

function Toggle({ title, hint, k }: { title: string; hint?: string; k: 'shiftLock' | 'leftDrag' | 'autoRes' | 'dayCycle' | 'fps' }) {
    const { engine } = useApp();
    const on = useStore(settingsStore, (s) => s[k]);
    return <Row title={title} hint={hint}>{(id) => <Switch on={on} labelledBy={id} onChange={(v) => engine.commands.applySettings({ [k]: v })} />}</Row>;
}

export function SettingsScreen() {
    const { engine } = useApp();
    const s = useStore(settingsStore, (x) => x);
    const res = useStore(hudStore, (x) => x.res);
    const quality = s.qualityMode === 'auto' ? 'auto' : s.quality;
    const set = (p: Partial<Settings>) => engine.commands.applySettings(p);
    const sens = Math.round(s.sens * 100) / 100;
    const lockKey = useKeyCap('shiftLock'), dragKey = useKeyCap('camDrag');
    return (
        <SubScreen tab="settings">
            <div className="setgrid">
                <Panel ribbon="Controls" icon="games" tone="sky">
                    <Row title="Camera sensitivity" hint="Mouse, arrow keys, touch and every game">
                        {(id) => (
                            <div className="setsens">
                                <Slider labelledBy={id} min={0.1} max={5} step={0.01} value={Math.min(5, Math.max(0.1, s.sens))} onChange={(v) => set({ sens: v })} show={false} />
                                <input type="number" className="wk-input setnum" min={0.01} max={10} step={0.01} key={sens} defaultValue={sens} aria-label="Camera sensitivity number"
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                    onBlur={(e) => { const v = parseFloat(e.currentTarget.value); if (Number.isFinite(v)) set({ sens: Math.min(10, Math.max(0.01, v)) }); }} />
                            </div>
                        )}
                    </Row>
                    <Row title="Camera mode" hint="Follow swings the camera behind you as you walk">
                        {() => <Seg label="Camera mode" value={s.camMode} onChange={(v) => engine.commands.setCameraMode(v)} options={[{ value: 'classic', label: 'Classic' }, { value: 'follow', label: 'Follow' }]} />}
                    </Row>
                    <Toggle k="shiftLock" title="Shift Lock" hint={`Tap ${lockKey} to lock the mouse and face forward`} />
                    <Toggle k="leftDrag" title="Left-drag turns camera" hint={dragKey === '—' ? 'Turn camera has no key' : `Holding ${dragKey} always works`} />
                </Panel>
                <Panel ribbon="Graphics" icon="sparkle" tone="grape">
                    <Row title="Quality" hint={quality === 'auto' ? `Auto picks for this device · now ${s.quality[0]!.toUpperCase() + s.quality.slice(1)}` : 'Lower it if things feel slow'}>
                        {() => <Seg label="Graphics quality" value={quality} onChange={(v) => engine.commands.setQuality(v)}
                            options={[{ value: 'auto', label: 'Auto' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} />}
                    </Row>
                    <Toggle k="autoRes" title="Auto resolution" hint={`Fewer pixels when it runs slowly${res < 0.99 ? ` · now ${Math.round(res * 100)}%` : ''}`} />
                    <Toggle k="dayCycle" title="Day and night" hint="A full day takes 12 minutes" />
                    <Toggle k="fps" title="Show FPS" />
                </Panel>
                <Panel ribbon="Sound" icon="sound" tone="leaf">
                    <Row title="Volume">
                        {(id) => <Slider labelledBy={id} min={0} max={1} step={0.05} value={s.volume} onChange={(v) => set({ volume: v })} show={(v) => `${Math.round(v * 100)}%`} />}
                    </Row>
                    <Row title="Music" hint="Menus, town and minigame soundtracks">
                        {(id) => <Slider labelledBy={id} min={0} max={1} step={0.05} value={s.musicVolume} onChange={(value) => set({ musicVolume: value })} show={(value) => `${Math.round(value * 100)}%`} />}
                    </Row>
                    <Row title="Town ambience" hint="Background sounds while exploring">
                        {(id) => <Slider labelledBy={id} min={0} max={1} step={0.05} value={s.ambienceVolume} onChange={(value) => set({ ambienceVolume: value })} show={(value) => `${Math.round(value * 100)}%`} />}
                    </Row>
                </Panel>
                <KeybindsPanel />
            </div>
        </SubScreen>
    );
}
