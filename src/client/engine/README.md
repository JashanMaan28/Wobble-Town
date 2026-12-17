# Engine and town

The engine runs one `Scene` at a time with a fixed 60 Hz simulation step, input as actions, sound,
graphics quality and avatars. The town (`../town`) is one scene. Nothing is global: everything hangs
off the object `createEngine()` returns, so a minigame can bring its own scene, world and characters.

## Files

| File | What it is |
|---|---|
| `engine.ts` | `createEngine(canvas)`: renderer, loop (fixed step + render), scenes, quality, commands, pause when the tab is hidden |
| `loop.ts` | `FixedStep`: the step accumulator (1/60 s, at most 6 steps a frame, `alpha` for drawing in between) |
| `input.ts` | `Input`: actions from keyboard, mouse (drag, pointer lock), gamepad and touch |
| `touch.ts` | `TouchControls`: the plain-DOM stick, look drag, pinch zoom and buttons (shown on touch devices) |
| `camera.ts` | `CameraRig`: the old third-person camera (zoom, wall pop, first person, shift lock, follow mode) |
| `quality.ts` | quality tiers, the first-run device guess, `deviceTier()`, `PerfGovernor` (adaptive step-down) |
| `world.ts` | `World`: boxes batched into one mesh per material per region, and the AABB collision world (grid, query, ray) |
| `body.ts` | `Body`: the humanoid controller's physics (walk 16, jump 50, gravity 196.2, step up 1.2, stick to stairs) |
| `character.ts` | `Character`: avatar + name tag + chat bubble + `Body`; sits, dies into pieces, respawns, animates |
| `avatar/items.ts` | item lists, `AvatarConfig`, `DEFAULT_AVATAR`, `randomAvatar`, `fixAvatar`, `NICE` names |
| `avatar/build.ts` | `buildAvatar` / `disposeAvatar` (shared geometry, materials shared by look and ref-counted) |
| `avatar/models.ts` | every accessory (hair, hats, face items, neck items, shoulder pets, back items), modelled in Blender (`public/avatar/*.glb`, made by `art/blender/accessories.py`): `loadAvatarModels`, `modelParts` |
| `avatar/animate.ts` | `animateAvatar`, `EMOTES` |
| `avatar/thumbnails.ts` | `Thumbnails` (headshots and item pictures as data URLs), `createAvatarPreview` (live, rotating, in any canvas) |
| `materials.ts` | `mat()` and `MaterialLib` (shared world materials, freed together) |
| `textures.ts` | canvas textures (`canvasTex`, the town's surfaces, `signTex`) |
| `sprites.ts` | name tags and chat bubbles |
| `sky.ts` | sky dome with stars, sun and moon |
| `bloom.ts` | the glow pass |
| `fx.ts` | `Effects` (confetti, pooled) |
| `sound.ts` | `Sound`: Web Audio playback, voice limits, mute, spatial panning and room transitions. `ui/wiring.ts` selects a sound scene for the title, menus, town or active game. |
| `audio-scenes.ts`, `audio-kit.ts` | Scene-specific instruments, cues and acoustic spaces. Give new game IDs their own profile; unknown IDs fall back to town. |
| `../town/audio/` | Local ambience and surface-dependent movement. `ambienceVolume` scales the environment independently of master volume. |
| `music.ts`, `score.ts` | Stereo town keys and scene-specific match scores. The audio clock drives the beat, including Kart's final lap. Music fades between games, ducks under important cues and uses `musicVolume` and master volume without consuming effect voices. |
| `emitter.ts`, `math.ts`, `constants.ts` | small helpers and the hand-tuned numbers |

Town (`../town`): `town.ts` (the `TownScene`), `build.ts` (every building, prop, sign and seat),
`layout.ts`, `kit.ts`, `daynight.ts`, `remotes.ts` (other players), `move.ts` (the network movement buffer and sender).

Stores (`../state`): `settings.ts` (saved settings, `updateSettings`), `hud.ts` (what the HUD draws, `toast`).

## Starting

```ts
import { createEngine } from './engine';
import { TownScene } from './town/town';

const engine = createEngine(canvas);          // starts its loop; pauses itself while the tab is hidden
const town = new TownScene({ avatar, onGameSpot: (id) => openLobby(id) });
engine.setScene(town);
town.attachNet(net);                          // optional: other players (works without)
// hello to the server: { tier: engine.device.tier } (or deviceTier() from './engine/quality')
```

## For minigame authors

### Your own scene

```ts
import * as THREE from 'three';
import type { Engine, Scene } from '../engine';
import { World, Character, CameraRig, MaterialLib } from '../engine';

class ArenaScene implements Scene {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    world = new World();
    lib = new MaterialLib();
    rig = new CameraRig();
    me!: Character;
    engine!: Engine;

    enter(engine: Engine) {
        this.engine = engine;
        const floor = this.lib.get('#c8cbcf');
        this.world.solid(-50, -1, -50, 50, 0, 50, floor);   // boxes are drawn and collided with
        this.world.flush(this.scene);                        // batch them into meshes
        this.me = new Character({ parent: this.scene, world: this.world, avatar });
    }
    exit() {}
    fixedUpdate(dt: number) {                                // 1/60 s
        const inp = this.engine.input, mv = inp.readMove();
        this.me.beginStep();
        const w = this.rig.wish(mv.x, mv.y, { x: 0, z: 0 });
        this.me.walk(dt, w.x, w.z, inp.held('jump') || inp.pressed('jump'));
        this.me.faceMove(dt, w.x, w.z);
        if (inp.pressed('fire')) { /* ... */ }
    }
    update(dt: number, alpha: number) {                      // every drawn frame
        this.me.animate(dt, this.engine.time, alpha);        // draws between the last two steps
        this.rig.applyInput(this.engine.input);
        this.rig.update(dt, this.camera, this.me.av.root.position, this.me.focus(new THREE.Vector3()), this.world);
        this.engine.input.wantLock = this.rig.wantsLock;
    }
    bloom() { return null; }                                 // or [strength, threshold]
    dispose() { this.me.dispose(); this.world.dispose(); this.lib.dispose(); }
}
engine.setScene(new ArenaScene());   // and engine.setScene(town) to go back
```

Optional scene hooks: `onQuality(tier, spec)`, `onSettings(settings)`, `resetCharacter()`.
A `World` with `groundY = null` has no ground (fall into the void); `Body.killY` is where you die.

### Playing inside the town

```ts
const release = town.takeOver({
    step(dt, input) { /* move town.me yourself (or seat it) */ },
    camera(dt, alpha, camera) { /* place the camera */ },
    prompt: () => ({ text: 'Stand up', obj: 'Card table', act: leave, x, y, z }),
    hideMe: false, wantLock: false,
});
// ... later
release();
```

### Adding your spot to the town

```ts
town.addBuilder((c) => {                         // before or after the town is built
    c.world.solid(x0, 0, z0, x1, 3, z1, c.cmat('#8d6e63'));
    c.addSign(x, 6, z, 8, 1.6, c.signTex('WOBBLE BLUFF', 'PRESS E', '#6f4e37'));
    c.addSeat(x, 2.2, z, Math.PI, 'Chair');
    c.addInteractable({ x, y: 0, z, r: 6, text: 'Play', obj: 'Wobble Bluff', act: () => openLobby('cards') });
});
const remove = town.addInteractable({ ... });    // or one at a time
```

The base town's own spots (the Wobble Strike and Wobbly Soccer cabinets in the arcade, the Wobble Kart arch)
call `onGameSpot(id)` from the `TownScene` options and emit `town.events.on('gameSpot', id => ...)`.

### Input

Game code reads actions, never keys:

- `input.readMove()`: `{ x, y }`, x = right, y = forward, length 0..1 (keys, touch stick, gamepad).
- `input.look`: `{ x, y }` camera turn this frame in radians (add x to yaw, y to pitch). `input.zoom`: steps, + = out.
- `input.held(action)`, `input.pressed(action)` (since the last fixed step), `input.onPress(action, fn)` (at once).
- Built-in actions: `forward back left right turnLeft turnRight jump use sprint shiftLock zoomIn zoomOut emote1..emote5 chat menu players horn mouse0..mouse4 camDrag games phone map` (defaults in `keys.ts`). Mouse buttons are codes like keys (`Mouse0` left, `Mouse2` right), so players can rebind them in Settings → Keys; `setBase` applies their keys and waits while a game has the action pushed.
- Your own: `input.bind('fire', ['KeyF'])`, `input.unbind('fire')`.
- Touch buttons: `const b = input.touch.addButton({ action: 'fire', label: '🔫', big?, toggle?, slot?: 'main' | 'top' })`;
  `b.show(false)`, `b.remove()`. Built-ins: `input.touch.showBuiltIn('use' | 'jump' | 'sprint' | 'zoomIn' | 'zoomOut', on)`.
- `input.wantLock = true` keeps the mouse locked (shooters). `input.enabled = false` while a menu is open.

### Characters and avatars

```ts
const ch = new Character({ parent, world, avatar: fixAvatar(json), name: 'Bot', hooks: { jump, land, step, die, respawn, touch }, spawn: (ch, out) => out.set(0, 0, 0) });
ch.place(x, y, z, yaw);  ch.beginStep();  ch.walk(dt, wx, wz, jump, speed);  ch.animate(dt, t, alpha);
ch.say('hi');  ch.emote = 'wave';  ch.sit(seat);  ch.standUp();  ch.die();  ch.respawn();  ch.setAvatar(cfg);
ch.netState = 'dance';   // drive the animation directly (other players)
ch.dispose();
```

`randomAvatar(name?)`, `fixAvatar(anything)`, `DEFAULT_AVATAR`, `HAIRS HATS FACES FACEACCS NECKS SHOULDERS SHIRTS PANTS BACKS SKINS COLORS HAIR_COLORS`,
`NICE` (display names), `AVATAR_ITEMS`. `AvatarConfig` is assignable to the protocol's `Avatar`.

## For UI authors

- **Stores** (zustand vanilla, read with `useStore`):
  - `settingsStore` (`../state/settings`): `sens camMode shiftLock quality volume musicVolume ambienceVolume fps dayCycle leftDrag autoRes qualityMode`.
    Change with `updateSettings(patch)` or `engine.commands.applySettings(patch)`; the engine reacts.
  - `hudStore` (`../state/hud`): `prompt {text, obj, x, y, key} | null`, `clock {time, day}`, `pointerLocked`, `touch`,
    `shiftLock`, `stamina`, `fps`, `res`, `toasts`. `toast(text, ms)` shows one.
- **Commands**: `engine.commands.resetCharacter()`, `.setCameraMode('classic' | 'follow')`, `.setQuality('low' | 'medium' | 'high' | 'auto')`,
  `.applySettings(patch)`. `engine.input.enabled = false` while a menu is open.
- **Town**: `town.say(text)` (bubble, chat, server; `/e wave` plays an emote), `town.playEmote('dance')`, `town.setAvatar(cfg)`,
  `town.usePrompt()` (the prompt was tapped), `town.teleport(x, y, z)`, `town.events.on('chat' | 'system' | 'gameSpot', fn)`.
- **Pictures**: `engine.thumbnails.avatar(cfg, 'head' | 'body' | 'back', size)` and `engine.thumbnails.item('hat', 'crown', base?)`
  return PNG data URLs (cached); `engine.thumbnails.draw(cfg, mode, size)` returns a canvas.
  Live preview for the editor: `const p = createAvatarPreview(canvas, cfg); const off = engine.onFrame((dt) => p.tick(dt));`
  then `p.set(cfg)`, `p.emote('wave')`, and `off(); p.dispose()` when it closes.
- **Device tier** for the network hello: `engine.device.tier` or `deviceTier()`.
