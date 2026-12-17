// The admin panel's Powers tab: special powers to play and test with. Your own (fly, noclip, god mode, speed,
// teleports, the free camera, game speed...), powers over everyone (the clock, a world event, bring or freeze
// everyone, fireworks, vanish), Wobux, every room in play, and the cheats of the match you're in (Match.cheats).
// The switches live in state/powers.ts; powers.ts (next to this) puts them into the engine and the town.

import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { GAMES } from '../../../shared/games';
import { accountStore } from '../../state/account';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { loadWaypoints, powerNames, powersStore, saveWaypoints, setPowers, type PowerFlags, type Waypoint } from '../../state/powers';
import { clockText } from '../../town/daynight';
import { PLAZA, RUNWAY, SPAWN_AT } from '../../town/layout';
import { CAR_COLORS } from '../../town/town';
import { useApp } from '../app';
import { Button, Chips, Icon, Panel, Slider, Swatches, Switch, Tag } from '../kit';
import { adminAct, adminStore, closeAdmin } from './admin';
import { resetPowers } from './powers';
import { AdminRng } from './AdminRng';
import { AdminCasino } from './AdminCasino';

const x = (v: number) => `${v}x`;
const fmt = (n: number) => n.toFixed(1);

/** one power with a switch */
function Toggle({ k, name, hint }: { k: keyof PowerFlags; name: string; hint?: ReactNode }) {
    const on = useStore(powersStore, (s) => !!s[k]);
    const id = `admpow-${k}`;
    return (
        <div className="admpow">
            <span className="admpow__t" id={id}><b>{name}</b>{hint && <small>{hint}</small>}</span>
            <Switch on={on} labelledBy={id} onChange={(v) => setPowers({ [k]: v })} />
        </div>
    );
}

/** one multiplier with a slider */
function Scale({ k, name, min, max, step, hint }: { k: 'speed' | 'jump' | 'grav' | 'size'; name: string; min: number; max: number; step: number; hint?: string }) {
    const v = useStore(powersStore, (s) => s[k]);
    const id = `admpow-${k}`;
    return (
        <div className="admpow admpow--slide">
            <span className="admpow__t" id={id}><b>{name}</b>{hint && <small>{hint}</small>}</span>
            <Slider value={v} min={min} max={max} step={step} labelledBy={id} show={x} onChange={(n) => setPowers({ [k]: n })} />
            {v !== 1 && <Button size="sm" tone="paper" onClick={() => setPowers({ [k]: 1 })}>1x</Button>}
        </div>
    );
}

/** redraw every so often (positions, the match's cheats, rooms) */
function useTick(ms: number): void {
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

function Me() {
    const app = useApp();
    const phase = useStore(gameStore, (s) => s.phase);
    const s = useStore(powersStore, (p) => p);
    const town = phase === 'town';
    const active = powerNames(s);
    return (
        <Panel ribbon="Me" icon="bolt" tone="grape" className="admsec" right={active.length ? <Tag>{active.length} on</Tag> : undefined}>
            <p className="wk-muted">Your own powers. Movement powers work in town; nobody else sees them except where they take you.</p>
            <Toggle k="fly" name="Fly" hint={<>Key <kbd>F</kbd> · Space up, Q down, Shift faster</>} />
            <Toggle k="noclip" name="Noclip" hint={<>Key <kbd>N</kbd> · walk and fly through walls</>} />
            <Toggle k="god" name="God mode" hint="Lava and kill bricks can't hurt you; falling off the world puts you back" />
            <Toggle k="stamina" name="Endless sprint" hint="Hold Shift forever" />
            <Toggle k="airJump" name="Air jump" hint="Jump again in mid-air, as often as you like" />
            <Scale k="speed" name="Speed" min={0.5} max={10} step={0.5} />
            <Scale k="jump" name="Jump height" min={0.5} max={5} step={0.25} />
            <Scale k="grav" name="Gravity" min={0.1} max={3} step={0.1} />
            <Scale k="size" name="Size" min={0.25} max={4} step={0.25} hint="Only on your screen" />
            <div className="admline">
                <Button tone="sky" icon="reset" disabled={!town} onClick={() => { app.town.resetCharacter(); }}>Respawn</Button>
                <Button tone="leaf" icon="heart" disabled={!town} onClick={() => { app.town.launch(1); closeAdmin(); }}>Launch me</Button>
                <Button tone="paper" icon="broom" onClick={() => { resetPowers(); toast('Powers back to normal'); }}>Reset my powers</Button>
            </div>
        </Panel>
    );
}

function Teleport() {
    const app = useApp();
    const phase = useStore(gameStore, (s) => s.phase);
    const [wps, setWps] = useState<Waypoint[]>(() => loadWaypoints());
    const [xyz, setXyz] = useState('');
    const [name, setName] = useState('');
    useTick(400);
    const town = phase === 'town', T = app.town;
    const me = T.me;
    const go = (px: number, py: number, pz: number) => { if (!town) { toast('Teleports work in town'); return; } closeAdmin(); T.teleport(px, py, pz); };
    const cp = T.layout?.checkpoints ?? {};
    const spots: [string, number, number, number][] = [
        ['Spawn', SPAWN_AT.x, SPAWN_AT.y + 0.2, SPAWN_AT.z],
        ['Fountain', PLAZA.x + 14, 0.5, PLAZA.z],
        ['Airfield', RUNWAY.parkX - 26, 0.5, RUNWAY.parkZ],
        ...(cp.obby ? [['Obby start', cp.obby.x, cp.obby.y + 0.3, cp.obby.z] as [string, number, number, number]] : []),
        ...(cp.obby2 ? [['Obby halfway', cp.obby2.x, cp.obby2.y + 0.3, cp.obby2.z] as [string, number, number, number]] : []),
        ['Sky view', PLAZA.x, 160, PLAZA.z + 40],
    ];
    // everything in town you can press E on, once per name
    const seen = new Set<string>();
    const things = T.interactables.filter((i) => { const k = i.obj || i.text; if (!k || seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => (a.obj || a.text).localeCompare(b.obj || b.text));
    const save = () => {
        const n = name.trim() || `Spot ${wps.length + 1}`;
        const next = [...wps.filter((w) => w.name !== n), { name: n.slice(0, 24), x: me.x, y: me.y, z: me.z }];
        setWps(next); saveWaypoints(next); setName('');
    };
    const typed = () => {
        const v = xyz.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
        if (v.length === 2) go(v[0]!, 2, v[1]!);
        else if (v.length >= 3) go(v[0]!, v[1]!, v[2]!);
        else toast('Type x y z (or just x z)');
    };
    return (
        <Panel ribbon="Teleport" icon="map" tone="sky" className="admsec" right={town ? <Tag>{fmt(me.x)}, {fmt(me.y)}, {fmt(me.z)}</Tag> : undefined}>
            <p className="wk-muted">In town press <kbd>T</kbd> to jump to wherever the mouse points. Players: Manage tab, Go to.</p>
            <h4 className="admh">Places</h4>
            <div className="admchips">{spots.map(([n, a, b, c]) => <Button key={n} size="sm" tone="sky" disabled={!town} onClick={() => go(a, b, c)}>{n}</Button>)}</div>
            {things.length > 0 && <>
                <h4 className="admh">Games and things to use</h4>
                <div className="admchips">{things.map((i) => <Button key={i.obj + i.text} size="sm" disabled={!town} onClick={() => go(i.x + 3, i.y + 0.3, i.z + 3)}>{i.obj || i.text}</Button>)}</div>
            </>}
            <h4 className="admh">Coordinates</h4>
            <form className="admline" onSubmit={(e) => { e.preventDefault(); typed(); }}>
                <input className="wk-input" placeholder="x y z" value={xyz} onChange={(e) => setXyz(e.currentTarget.value)} aria-label="Coordinates" />
                <Button type="submit" tone="sky" disabled={!town}>Go</Button>
            </form>
            <h4 className="admh">Saved spots <small className="wk-muted">(this browser)</small></h4>
            <form className="admline" onSubmit={(e) => { e.preventDefault(); save(); }}>
                <input className="wk-input" maxLength={24} placeholder="Name this spot" value={name} onChange={(e) => setName(e.currentTarget.value)} aria-label="Spot name" />
                <Button type="submit" tone="leaf" icon="pin" disabled={!town}>Save where I am</Button>
            </form>
            <div className="admchips">
                {wps.map((w) => (
                    <span key={w.name} className="admwp">
                        <Button size="sm" tone="grape" disabled={!town} onClick={() => go(w.x, w.y + 0.2, w.z)}>{w.name}</Button>
                        <button type="button" className="admwp__x" aria-label={`Forget ${w.name}`} onClick={() => { const n = wps.filter((q) => q !== w); setWps(n); saveWaypoints(n); }}><Icon name="close" /></button>
                    </span>
                ))}
                {!wps.length && <span className="wk-muted">None yet</span>}
            </div>
        </Panel>
    );
}

function ViewAndTime() {
    const app = useApp();
    const ts = useStore(powersStore, (s) => s.timeScale);
    const [min, setMin] = useState(() => Math.round(app.town.day?.clockMin ?? 480));
    const [stop, setStop] = useState(app.town.clockFrozen);
    const S = useStore(adminStore, (s) => s.state);
    const presets: [string, number][] = [['Dawn', 360], ['Noon', 720], ['Sunset', 1110], ['Night', 1380], ['Midnight', 0]];
    return (
        <Panel ribbon="View and time" icon="camera" tone="sun" className="admsec">
            <Toggle k="freecam" name="Free camera" hint={<>Key <kbd>F2</kbd> · works in every game. WASD, E/Q up and down, drag to look, wheel for speed</>} />
            <Toggle k="hideHud" name="Hide the HUD" hint={<>Key <kbd>F4</kbd> · for screenshots and videos</>} />
            <Toggle k="coords" name="Show my position" hint="In the corner, with the powers that are on" />
            <Toggle k="boxes" name="Show collision boxes" hint="Town only · red kills, green checkpoints" />
            <Toggle k="hotkeys" name="Admin keys" hint={<><kbd>`</kbd> this panel · <kbd>F</kbd> <kbd>N</kbd> <kbd>T</kbd> in town · <kbd>F2</kbd> <kbd>F4</kbd></>} />
            <h4 className="admh" id="admts">Game speed <small className="wk-muted">(your game only: slow motion or fast forward, in town and in matches)</small></h4>
            <Chips labelledBy="admts" value={ts} onChange={(v) => setPowers({ timeScale: v })}
                options={[0.1, 0.25, 0.5, 1, 1.5, 2, 3, 4].map((v) => ({ value: v, label: x(v) }))} />
            <h4 className="admh" id="admclock">Time of day · {clockText(min)}</h4>
            <Slider value={min} min={0} max={1430} step={10} labelledBy="admclock" show={clockText} onChange={(v) => { setMin(v); app.town.setClock(v); }} />
            <div className="admchips">{presets.map(([n, m]) => <Button key={n} size="sm" tone="sun" onClick={() => { setMin(m); app.town.setClock(m); }}>{n}</Button>)}</div>
            <div className="admpow">
                <span className="admpow__t" id="admstop"><b>Stop the clock</b><small>Just for you (or tick it before setting it for everyone)</small></span>
                <Switch on={stop} labelledBy="admstop" onChange={(v) => { setStop(v); app.town.clockFrozen = v; }} />
            </div>
            <div className="admline">
                <Button tone="grape" icon="globe" onClick={() => adminAct('time', { min, stop })}>Set it for everyone</Button>
                {S?.clock && <Button tone="paper" onClick={() => adminAct('time', { clear: true })}>Let everyone's clock run free</Button>}
            </div>
        </Panel>
    );
}

function Everyone() {
    const app = useApp();
    const S = useStore(adminStore, (s) => s.state);
    const w = S?.world ?? { grav: 1, speed: 1, jump: 1 };
    const [ev, setEv] = useState(w);
    useEffect(() => { setEv(S?.world ?? { grav: 1, speed: 1, jump: 1 }); }, [S?.world?.grav, S?.world?.speed, S?.world?.jump]);
    const me = app.town.me;
    const here = () => ({ x: me.x, y: me.y + 0.2, z: me.z });
    const on = w.grav !== 1 || w.speed !== 1 || w.jump !== 1;
    const presets: [string, typeof ev][] = [['Moon', { grav: 0.25, speed: 1, jump: 1.5 }], ['Speed day', { grav: 1, speed: 2.5, jump: 1 }], ['Bouncy', { grav: 1, speed: 1, jump: 2.5 }], ['Heavy', { grav: 2.5, speed: 0.75, jump: 0.75 }], ['Normal', { grav: 1, speed: 1, jump: 1 }]];
    return (
        <Panel ribbon="Everyone" icon="people" tone="berry" className="admsec" right={on ? <Tag tone="berry">event on</Tag> : undefined}>
            <p className="wk-muted">Powers over every player online. Admins are never frozen.</p>
            <div className="admline">
                <Button tone="sky" icon="people" onClick={() => adminAct('bringall', here())}>Bring everyone here</Button>
                <Button tone="leaf" icon="rocket" onClick={() => adminAct('launch', { id: '*' })}>Launch everyone</Button>
                <Button tone="tang" icon="skull" onClick={() => adminAct('slay', { id: '*' })}>Respawn everyone</Button>
                <Button tone="sun" icon="sparkle" onClick={() => { adminAct('boom', here()); }}>Fireworks here</Button>
            </div>
            <div className="admline">
                <Button tone="sky" icon="snow" onClick={() => adminAct('freeze', { id: '*', on: true })}>Freeze everyone</Button>
                <Button tone="paper" icon="fire" onClick={() => adminAct('freeze', { id: '*', on: false })}>Unfreeze everyone</Button>
            </div>
            <div className="admpow">
                <span className="admpow__t" id="admvan"><b>Vanish</b><small>Nobody sees you in town (you still show in the people list)</small></span>
                <Switch on={!!S?.you.hid} labelledBy="admvan" onChange={(v) => adminAct('vanish', { on: v })} />
            </div>
            <div className="admpow">
                <span className="admpow__t" id="admbadge"><b>Admin badge</b><small>An ADMIN badge in the player list and chat, and a gold [Admin] name tag in town. On when you log in, unless you turned it off</small></span>
                <Switch on={!!S?.you.badge} labelledBy="admbadge" onChange={(v) => adminAct('badge', { on: v })} />
            </div>
            <h4 className="admh">World event <small className="wk-muted">(everyone, in town, until you set it back)</small></h4>
            {(['grav', 'speed', 'jump'] as const).map((k) => (
                <div key={k} className="admpow admpow--slide">
                    <span className="admpow__t" id={`admev-${k}`}><b>{k === 'grav' ? 'Gravity' : k === 'speed' ? 'Speed' : 'Jump height'}</b></span>
                    <Slider value={ev[k]} min={k === 'grav' ? 0.1 : 0.25} max={k === 'grav' ? 3 : 5} step={k === 'grav' ? 0.05 : 0.25} labelledBy={`admev-${k}`} show={x} onChange={(n) => setEv({ ...ev, [k]: n })} />
                </div>
            ))}
            <div className="admchips">{presets.map(([n, p]) => <Button key={n} size="sm" tone="paper" onClick={() => setEv(p)}>{n}</Button>)}</div>
            <div className="admline">
                <Button tone="berry" icon="globe" onClick={() => adminAct('world', ev)}>Start it for everyone</Button>
                {on && <Button tone="paper" onClick={() => adminAct('world', { grav: 1, speed: 1, jump: 1 })}>Back to normal</Button>}
            </div>
        </Panel>
    );
}

function Wobux() {
    const mine = useStore(accountStore, (s) => s.acct?.u ?? '');
    const [u, setU] = useState('');
    const [n, setN] = useState('100');
    const give = (sign: 1 | -1, who = u.trim()) => {
        const k = Math.trunc(Number(n));
        if (!who) { toast('Type a username'); return; }
        if (!Number.isFinite(k) || k <= 0) { toast('Type how many'); return; }
        adminAct('wobux', { u: who, n: sign * k });
    };
    return (
        <Panel ribbon="Wobux" icon="coins" tone="leaf" className="admsec">
            <p className="wk-muted">Give or take Wobux on any account. They see the new balance at once if they're online.</p>
            <form className="admline" onSubmit={(e) => { e.preventDefault(); give(1); }}>
                <input className="wk-input" maxLength={16} placeholder="Username" value={u} onChange={(e) => setU(e.currentTarget.value)} aria-label="Username" autoComplete="off" />
                <input className="wk-input admnum" inputMode="numeric" placeholder="How many" value={n} onChange={(e) => setN(e.currentTarget.value.replace(/[^\d]/g, '').slice(0, 9))} aria-label="How many Wobux" />
                <Button type="submit" tone="leaf" icon="plus">Give</Button>
                <Button tone="berry" icon="minus" onClick={() => give(-1)}>Take</Button>
            </form>
            {mine && <div className="admchips">
                {[100, 1000, 10000, 100000].map((k) => <Button key={k} size="sm" tone="leaf" onClick={() => adminAct('wobux', { u: mine, n: k })}>Give me {k.toLocaleString('en-US')}</Button>)}
            </div>}
        </Panel>
    );
}

function Vehicles() {
    const app = useApp();
    const phase = useStore(gameStore, (s) => s.phase);
    const town = phase === 'town';
    return (
        <Panel ribbon="Vehicles" icon="car" tone="tang" className="admsec">
            <p className="wk-muted">A car of your own appears in front of you (everyone sees it). The plane takes off from the airfield.</p>
            <Swatches label="Spawn a car" value="" list={CAR_COLORS.map(([, c]) => c)} onPick={(c) => { if (!town) { toast('Cars are in town'); return; } closeAdmin(); app.town.spawnCar(c); }} />
            <div className="admline">
                <Button tone="sky" icon="plane" disabled={!town} onClick={() => { closeAdmin(); app.town.boardPlane(); }}>Fly the plane</Button>
            </div>
        </Panel>
    );
}

function ThisMatch() {
    const app = useApp();
    const g = useStore(gameStore, (s) => s.g);
    const phase = useStore(gameStore, (s) => s.phase);
    const watching = useStore(gameStore, (s) => s.watching);
    const [sure, setSure] = useState(false);
    const [, bump] = useState(0);
    useTick(500);
    if (phase !== 'playing' || !g) return null;
    const cheats = app.games.cheats();
    return (
        <Panel ribbon={`This match · ${GAMES[g].name}`} icon="games" tone="grape" className="admsec admsec--wide">
            {watching && <p className="wk-muted">You're watching, so there's nothing to cheat with here.</p>}
            <div className="admcheats">
                {cheats.map((c) => c.on ? (
                    <div key={c.id} className="admpow">
                        <span className="admpow__t" id={`admc-${c.id}`}><b>{c.label}</b>{c.hint && <small>{c.hint}</small>}</span>
                        <Switch on={c.on()} labelledBy={`admc-${c.id}`} onChange={() => { c.act(); bump((n) => n + 1); }} />
                    </div>
                ) : (
                    <div key={c.id} className="admpow">
                        <span className="admpow__t"><b>{c.label}</b>{c.hint && <small>{c.hint}</small>}</span>
                        <Button size="sm" tone="grape" onClick={() => { c.act(); bump((n) => n + 1); }}>Do it</Button>
                    </div>
                ))}
                {!cheats.length && !watching && <p className="wk-muted">This game has no cheats right now (some only show for the player running the match, or in a certain part of it).</p>}
            </div>
            <div className="admline">
                {sure ? <>
                    <Button tone="berry" onClick={() => { setSure(false); app.games.adminEnd(); closeAdmin(); }}>Yes, end it for everyone</Button>
                    <Button tone="paper" onClick={() => setSure(false)}>No</Button>
                </> : <Button tone="berry" icon="flag" onClick={() => setSure(true)}>End the match now</Button>}
            </div>
        </Panel>
    );
}

function Rooms() {
    const { net } = useApp();
    useTick(1000);
    const rooms = net.rooms.list;
    return (
        <Panel ribbon="Rooms" icon="joystick" tone="sky" className="admsec" right={<Tag>{rooms.length}</Tag>}>
            <p className="wk-muted">Every lobby and match going on. Ending a match sends its players back to the lobby; closing a room sends them to town.</p>
            {rooms.map((r) => (
                <div key={r.g + r.id} className="admrow wk-card wk-card--static">
                    <div className="admn">
                        <b>{GAMES[r.g]?.name ?? r.g}</b>
                        <span>{r.state === 'playing' ? 'playing' : 'in the lobby'} · {r.members.length} player{r.members.length === 1 ? '' : 's'}{r.watchers ? ` · ${r.watchers} watching` : ''} · {r.members.map((id) => net.nameOf(id)).join(', ')}</span>
                    </div>
                    <div className="admb">
                        {r.state === 'playing' && <Button size="sm" tone="tang" onClick={() => adminAct('endroom', { g: r.g, room: r.id })}>End match</Button>}
                        <Button size="sm" tone="berry" onClick={() => adminAct('closeroom', { g: r.g, room: r.id })}>Close room</Button>
                    </div>
                </div>
            ))}
            {!rooms.length && <div className="admnone">No rooms right now</div>}
        </Panel>
    );
}

export function AdminPowers() {
    useEffect(() => { adminAct('state'); }, []);
    const on = useStore(powersStore, (s) => s.on);
    if (!on) return <div className="admnone">Log in as admin to use powers</div>;
    return (
        <div className="admpowers">
            <ThisMatch />
            <div className="admgrid">
                <Me />
                <Teleport />
                <ViewAndTime />
                <Everyone />
                <Wobux />
                <Vehicles />
            </div>
            <AdminRng />
            <AdminCasino />
            <Rooms />
        </div>
    );
}
