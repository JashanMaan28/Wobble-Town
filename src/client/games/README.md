# Writing a minigame

A minigame is one folder, `games/<id>/`. Nothing else has to change: `registry.ts` finds every
`games/*/def.ts` by itself. `types.ts` is the interface; `runner.ts` starts, ends and leaves matches.

Two finished games to read before writing one: `kart/` (a race, each player simulates their own kart,
the sim runs the bots) and `brawl/` (a fighter, hits are applied by the player who was hit). The
smallest possible game is the test fixture `e2e/harness/games/walkabout.ts`.

## Files

| File | What it is |
|---|---|
| `def.ts` | Exports `def: MinigameDef`. In the main bundle, so keep it tiny: info, icon, blurb, controls, `settings`, `picks`, `addToTown`, `load: () => import('./index')`. No three.js-heavy imports. |
| `index.ts` | Exports `buildRoster`, `create`, `Hud`. Its own chunk, loaded on first play. |
| `store.ts` | A zustand vanilla store for what the HUD shows. Things that change every frame go in a plain object the HUD reads in `requestAnimationFrame`, not in the store. |
| `hud.tsx`, `hud.css` | The React HUD. Every class name starts with `<id>-` (the app has global classes such as `.pop`). |
| the rest | Rules as pure modules (no three.js scene, no DOM) so they can be unit tested, then a scene that ties them to the engine. |

Game logic never imports React. Only `hud.tsx` does.

## The lobby is drawn for you

`def.settings` are the host's settings and `def.picks` each player's own choice. The lobby UI draws
them (`select`, `toggle`, `range`, with `when` to hide one), shows `def.controls`, and handles
ready-up, start, solo play and watching. `buildRoster` turns the lobby into the roster: humans,
teams (keep `LobbyPlayer.party` together) and bots. It must give the same answer for the same
arguments.

## One match, four ways

`create(ctx)` is called for all of these and the same code must handle them:

| Way | How to tell | What to do |
|---|---|---|
| Alone | `ctx.mesh === null` | Run everything. |
| Online, I'm the sim | `ctx.isSim()` | Run my player, the bots and the shared rules (rounds, score, the end). |
| Online, a player | `!ctx.isSim()` | Run my player. Take shared things from the sim. |
| Watching | `ctx.watching` | Draw everything, control nothing, send nothing. |

- **The sim can change mid-match.** `onSimChange(sim, mine)` fires when the old sim leaves. Every
  client must already hold enough state to take over the bots and the rules at that moment.
  `ctx.simId()` says who the sim is now. Only accept sim-only messages (the end, round changes, bot
  states) from the current sim.
- **`onPeerLeft(id)`**: someone left. **`onWatcher(id)`**: sim only; send that watcher a snapshot
  with `mesh.send(snapshot, { to: id })`.
- **Ending:** the sim calls `ctx.end(res)` (alone: any time). Show your results first; when `end` is
  called everyone goes back to the lobby at once. Kart and Brawl keep online results up for 20 s.
- **Stats:** `ctx.stats({ wins: 1, w_<id>: 1 })` on a win, `kills`, and `mins` (whole minutes played,
  reported by the game when the match is disposed). Caps are in `src/shared/api.ts`.

## Network

Messages that reach you while your game's code is still loading (a watcher arriving, a late start)
are kept and delivered, in order, right after `start()` returns. Register your `mesh.on('message')`
listener in `create()` or `start()` and you won't miss the sim's first snapshot. `ctx.watchers()`
lists who is watching.

`ctx.mesh` connects every player and watcher in the room directly to every other. There is no
server in between, so send as often as the game needs.

- **State** (positions, 20 to 30 times a second): `mesh.send(bytes, { reliable: false })`. Use a
  small binary frame with the sender's clock in it. Draw other players from a short interpolation
  buffer. A link that can't connect directly goes through the server, which thins unreliable
  messages to 10 a second, so drawing must cope with that.
- **Events** (a hit, a pickup, a round ending): `mesh.send(json)`. Reliable, in order per sender.
- **Check what arrives.** Accept a player's state and events only from that player (or from the sim
  for bots). Ignore malformed messages.
- **Clocks:** `ctx.room.at` is when the match started on the server clock and `ctx.net.serverNow()`
  is that clock now. Use them to line up countdowns for late joiners and watchers.

## Admin cheats

Give the match a `cheats()` method returning `Cheat[]` (`types.ts`): toggles (with `on()`) and one-off
buttons. The admin panel's Powers tab lists them while you play. They must work alone and as the sim;
leave out (or say so in `hint`) the ones that need the sim when `!ctx.isSim()`, and return `[]` when
watching. Most games keep them in a `cheats.ts` next to the match.

## Engine notes that weren't obvious

- **Scene brightness:** give your scene `exposure(): number` and the engine applies it every frame.
  Without it the scene is drawn at 1.0. Don't set `renderer.toneMappingExposure` yourself.
- **Keys:** `const restore = input.pushBindings({ fire: ['KeyF'], jump: ['KeyW'] })` binds your
  actions (and may move built-in ones); call `restore()` in `dispose()`. During a match the UI takes
  only Esc (pause menu). For a results card that wants Esc or Enter, `const release =
  input.capture(['Escape'])` and call `release()` when the card closes.
- **Touch:** `input.touch.addButton({ action, label, pos: { right, bottom, size } })` places a button
  exactly; without `pos` it joins the automatic cluster round the jump button (8 places).
  `button.setCooldown(fraction, label)` greys it out. `input.touch.showBuiltIn('jump', false)` hides a
  built-in. Open the page with `?touch` to force touch controls on (browser tests do).
- **Sound:** `engine.sound.tone/noise` for one-shots, `engine.sound.loop({ type, freq, filter, gain })`
  for wind, engines and hums (`set()` to change, `stop()` to end), `engine.sound.now()` for the audio
  clock when scheduling music, `engine.sound.context/output` to build anything else.
- **Characters:** `new Character({ ..., ownMaterials: true })` when you fade or tint one fighter;
  otherwise everyone dressed alike shares materials. `roundedBox()` is exported from the engine.
- **Quality:** read `engine.spec` and implement `onQuality`. Build less scenery on `low`. Test on low.
- **HUD clicks:** your `Hud` is mounted inside an element with `pointer-events: none`. Put
  `pointer-events: auto` on anything clickable.
- **Pointer lock:** set `input.wantLock = true` for mouse-look games. Losing the lock opens the pause menu.
- **Town HUD:** hidden during a match unless `def.inTown` is set (games played inside the town with
  `town.takeOver`).

- **Progress of your own** (tasks, a level, unlocks): `ctx.save(key, text)` and `ctx.load(key)`. Saved on
  the account when logged in, in the browser for a guest. Works alone and online.
- **Paused:** alone, the pause menu and other menus switch `engine.input.enabled` off; treat that as
  paused if your game should stop. Online matches never pause.
- **Not in the engine (do it in your folder):** a first-person view model (render your own small scene
  from `scene.onAfterRender`, as `strike/viewmodel.ts` does), sound that comes from a place in the world,
  a body of another size than the standard character, and the mouse position while it isn't locked
  (listen on `engine.canvas` yourself, as `camo/` does).
- **Make `index.ts` at the same moment as `def.ts`.** `def.ts` imports `./index` lazily; if that file
  doesn't exist yet the whole dev server fails for everyone, because every `def.ts` is loaded at startup.

## Testing

- Unit tests next to the pure rules (`*.test.ts`).
- A browser test `e2e/<id>.spec.ts`, driven through `window.__wt` (`games.playSolo`, `net.rooms.join`,
  `games.startOnline()`), opening `/?autoplay` to skip the title. Cover solo, two browsers online,
  the sim leaving, a watcher, low quality and a phone. See `e2e/kart.spec.ts`.
- Take screenshots and look at them next to the old game.
