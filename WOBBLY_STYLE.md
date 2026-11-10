# Wobbly Games — Style Guide

How Wobbly Soccer and Wobbly Volleyball look, feel and are built. Follow this when making a new Wobbly game or changing an existing one, so they all feel like one family.

**Fastest way to start a new game:** copy `wobbly-soccer.html` and replace only the rules: goals, scoring, AI goals. Keep the cosmetics, menus, sound, effects, bots framework and online rooms. `wobbly-volleyball.html` was made this way; `build/build_volley.py` lists every change it took.

---

## 1. Format

- **One self-contained HTML file per game.** All CSS and JS inline, no image or audio files. The only network load is `supabase-js`, fetched on demand for online play, pinned to a version with an SRI hash.
- **Fixed 1024×576 stage** (`#game-container`), scaled to fit the window with CSS `transform: scale()`. The canvas is redrawn at device pixel ratio so it stays sharp. Ground line at **y = 480**.
- **Fixed 60 Hz simulation step** (accumulator loop, max 8 steps per frame), so speed is the same on every monitor. Rendering runs on `requestAnimationFrame`.
- Everything lives in one `(() => { 'use strict'; ... })()` with banner comments per section: DOM, CORE CONFIG, CONTENT, SETTINGS, SOUND, ACTOR, GAME STATE, INPUT, BOTS, EFFECTS, FLOW, SIMULATION, RENDERING, MENU UI, SCALING, ONLINE MULTIPLAYER, MAIN LOOP.
- Cosmetic packs are generated into the file (`node tools/cosmetics.js sync`); never edit them by hand.

## 2. Colour

| Token | Value | Use |
|---|---|---|
| `--bg-dark` | `#121214` | Page background, as `radial-gradient(circle at 50% 30%, #1d1d24, #121214 70%)` |
| `--neon-blue` | `#00d2ff` | Team 1 / Blue / left side / P1 |
| `--neon-red` | `#ff3838` | Team 2 / Red / right side / P2 |
| `--gold` | `#f1c40f` | The one accent: primary buttons, active chips, second word of titles, charge meter, full-charge glow, "GO!" |
| `--card-bg` | `rgba(255,255,255,0.07)` | Cards, with `1px solid rgba(255,255,255,0.1)` border, 16px radius |
| Muted text | `#8a98a5`, `#a4b0be`, `#6c7a86` | Labels, notes, hints (lightest → darkest) |
| Error | `#ff6b6b` | Error status text, low clock |

Blue is always left, red is always right. Never use team colours for anything but teams.

## 3. Type and copy

- Font stack: `'Segoe UI', Roboto, sans-serif` everywhere, canvas included.
- **Game title:** 3rem, weight 900, uppercase, letter-spacing 3px, dark drop shadow. First word white, second word gold: `Wobbly <span>Soccer</span>`.
- **Small labels:** 0.68rem, uppercase, letter-spacing 1px, muted.
- **Canvas banners:** 900 weight, 104px (64px for small ones), 12px dark stroke, pop in with `easeOutBack`, fade over the last quarter. Subtitle 28px white under it.
- Copy is short and plain. Separate items with a middle dot ` · `. Descriptions are one sentence. HUD and banners are UPPERCASE ("FIRST TO 11 · WIN BY 2", "GOAL!", "MATCH POINT").
- Key caps: `<b>` styled as white keys with a grey bottom shadow.

## 4. Screens and components

- **Overlays** (menu, pause, online, full time, cosmetic browser): `rgba(12,16,20,0.86)` over the live canvas, fade 0.25s with `.hidden`.
- **Main menu:** title, one-line subtitle about the core move, then three cards: **Player 1 card** (blue bottom border), **settings card** (gold bottom border), **Player 2 card** (red bottom border). Each player card: animated preview of the character, then Skin, Hat, Boots, Acc pickers, then a key reminder. Under the cards: a gold **primary button** plus a ghost **Play Online** button, and a dim hint line of shortcuts.
- **Chips:** pill buttons; the active one is gold with black text. Used for Mode, length, Opponent, Teams.
- **Pickers:** `◀ name ▶`. Clicking the name opens the searchable cosmetic grid (rarity shown as a coloured underline: rare blue, epic purple, legendary gold).
- **Big buttons:** gold pill with a soft gold glow; `.ghost` variant is translucent white. Hover lifts 2px.
- **HUD:** dark score pill at top centre with team tags (`P1`, `CPU`, `YOU`, player names), big team-coloured scores that pop on change, and a small info pill under it (mode, target or clock). Mute and pause icon buttons at the top right.
- **Full-time screen:** small "FULL TIME" / "FINAL SCORE" label, "<Name> Wins!" in the winner's colour, coloured score, a summary line, Rematch + Main Menu.
- **Mobile:** a rotate-to-landscape screen in portrait; round translucent touch buttons with team-coloured rims, using pointer capture.

## 5. Characters and feel

- **Players are wobbly blobs:** radius 32, a rounded capsule body, white eyes whose pupils follow the nearest ball, facing the opponent.
- **Core move — charge jump:** hold to charge (60 frames), the body squashes as it charges, glows gold when full, with a gold arc above the head. Release to launch: force 8.5 to 18; lean (±0.6 rad) sets the launch direction.
- **Wobble:** the angle springs towards its target (`angularVelocity += diff * 0.12; *= 0.82`), idles with a small sine sway, and gets knocked by collisions.
- **Core physics values stay fixed:** gravity 0.45, air resistance 0.99, player mass 10 / restitution 0.2, elastic circle-vs-circle collisions. Modes change gravity (Moon Ball 0.3) or the ball, never these defaults.
- **Per-game movement tuning is allowed when the sport needs it, and is kept in named constants.** Volleyball:
  - Walks properly: `WALK_ACCEL` 1.5, `WALK_MAX` 5 px/frame, about 300 px/s against soccer's 30.
  - Steers in the air: `AIR_ACCEL` 0.35, `AIR_MAX` 6.
  - Floats: players fall at 60% gravity while airborne, and half that again near the top of the jump. Jump force is scaled by √0.6, so jumps reach the same height but last about 60% longer, leaving time to line up a spike.
  - Soccer keeps the original feel.
- A second action on **S / ↓**: dig (soccer), spike in the air (volleyball). It always has a visible squash animation and its own sound.
- Team marker triangles above heads; labels (P1, BOT, YOU, names) during the countdown, in 2v2 and online.

## 6. Juice

Each of these is cheap and they add up. Keep all of them in every game:
- **Particles:** ground dust in the arena's colours on landings and jumps, team-coloured sparks on hits, gold sparkles on a full-charge jump, confetti on scoring and at full time.
- **Feedback:** screen shake on big hits and scores, a white flash on scoring, ball trails at speed, soft ground shadows that shrink with height, and arrows at the top edge for anything off screen.
- **Banners:** 3-2-1 with beeps, GO!, GOAL!/POINT!, streaks ("3 in a row"), OVERTIME, plus special calls (ACE!, SPIKE!, MATCH POINT, DEUCE).

## 7. Sound

- WebAudio synthesis only: `tone()` and band-passed `noise()`, through one master gain.
- Every sound is a named method on `Sound`, such as `kick`, `bounce`, `bump`, `jump(charge)`, `charged`, `beep`, `whistle`, `goal`, `fanfare` and `click`.
- Add new sounds as named methods and list them in `FX_SOUNDS`, so online guests hear them too.
- `M` mutes, and the mute setting is saved.

## 8. Game flow and options

- **States:** `MENU → COUNTDOWN (3 s) → PLAYING → GOAL (2 s) → short READY → ... → GAMEOVER`.
- **Keys:** P / Esc pauses (online it's a match menu, since online games can't be paused). Enter starts or rematches.
- **Modes:** Classic, Timed (a tie goes to overtime: next score wins), Multi-Ball, Moon Ball, Infinite. Add game-specific ones in the same `{ name, kind, desc, tag }` shape.
- **Opponent:** 2 Players / CPU Easy / CPU Normal / CPU Hard.
- **Teams:** 1v1 / 2v2 Bots / 2v2 Humans.
- **Keyboard:** P1 `W A D S` · P2 arrows · P3 `T F H G` · P4 `I J L K` (jump · lean left · lean right · action).
- **Settings:** saved to `localStorage` under a per-game key (`wobblySoccer.settings.v2`, `wobblyVolleyball.settings.v1`) and validated on load.

## 9. Bots

- Bots press the same inputs a player would, through `Bot.think()`.
- To decide, they run the real physics (`Actor` + `resolveCollision`) about 150 frames ahead for each candidate plan (lean × charge, plus game moves). They score the outcome with a game-specific `scorePlan` and pick the best.
- Difficulty is just numbers: `react` (cooldown), `noise` (randomness added to scores), `blunder` (chance of a random move), and which charges they consider.
- Effects and sounds are skipped while simulating (`simulating = true`).

## 10. Online rooms

- Supabase Realtime, host-authoritative:
  - The host runs the simulation and sends snapshots 20 times a second.
  - Guests send only input changes. They draw 100 ms behind with interpolation and predict their own player.
- **Rooms:** a 4-letter code, kept in the shared `rooms` table. Every lobby and hello message carries `GAME_ID` (`'soccer'`, `'volleyball'`), so a code typed into the wrong game gets a clear message instead of a broken match.
- **Lobby:** a Blue column and a Red column. Players click a seat to join a team, or click their own seat to get up. The host can clear anyone's seat. People without a seat watch. Empty 2v2 seats get bots, and so does the seat of anyone who leaves mid-match.
- `?nettest` runs rooms between tabs of one browser with no Supabase, which is how to test online play.

## 11. Wobbly Rooftops

- **The game:** a two-button rooftop duel. Hold jump to hop (your sway decides the direction). Hold shoot to sweep your arm, and release to fire. Shots knock you back, firing pushes you backwards, and you lose the round when you fall off the roof.
- **Wobble:** P1 A/D, P2 ←/→ lean, with the same tilt (0.6) and slow shuffle as the ball games. Leaning aims your hop and tips your aim; let go and the blob sways on its own again (`SWAY_AMP` 0.32). Two-button play still works.
- **Roof size:**
  - Short: the screen-sized rooftops.
  - Long: every rooftop stretched to 2048 wide. Chimneys and the billboard keep their size.
  - On Long roofs, the camera follows both blobs and zooms out (down to the whole roof), shots fly 60% further, and screen-edge arrows show anyone out of view.
  - Draw world things through the camera (`toScreen` / `toWorld`). The sky and skyline stay in screen space.
- **Blasters:** cartoon, push-only, never blood. Popper, Scatter, Zapper, Rattler and Boing, one random blaster per round shared by both players. Add one by adding an entry to `BLASTERS`.
- **Rooftops:** 9 maps. Platforms come in four kinds:
  - **Rectangles** (`x0`/`x1`/`top`/`bottom`). Roofs run off the bottom of the screen, chimneys are cover that stops shots, and `oneWay` ledges can be jumped through.
  - **Shaped roofs:** `pts` is the top surface as a line through points (`domePts()` and `zigzagPts()` help). Gentle slopes are walked up and are slippery (`SLIDE`, `SLOPE_FRICTION`); anything steeper than `STEP_UP` is a wall.
  - **Moving platforms:** `move: { ax, ay, period }`. Riders are carried along.
  - **Map flags:** `noScatter` and `noLobLong` keep the random blaster away from combinations that stall.
  - Add a map with an entry in `ARENAS`, its own sky (`storm` adds rain and lightning) and a roof `style` (`shingle`, `dome`, `zigzag`).
- **Body size:** blobs collide with their drawn body (feet at `FOOT` = 52 px below the centre, head at 42), not the ball games' radius, because roof edges are hard lines.
- **Power-up crates:** they parachute in (On/Off option):
  - Shield blocks one hit.
  - Mega Shot gives 3 shots at ×1.9 knock.
  - Triple gives 3 three-way shots.
  - Anchor halves knockback for 8 s.
  - You can shoot a crate off the roof, and the CPU goes for crates.
- **Juice:**
  - Hats fly off on head hits (HEADSHOT!), and there's a short freeze on big hits.
  - Callouts: CLOSE CALL! (back on a roof after going over after a hit), LONG SHOT!, OOPS! (fell off on your own), COMEBACK!, ON FIRE, MATCH POINT / FINAL ROUND.
  - Blobs teeter with a sweat drop on edges, and leave speed lines when flying.
  - Slow-motion zoom that follows a doomed blob down.
  - Sudden death (red tint, extra knock) after 45 s.
  - Synth music (♪ / N) that speeds up at match point and in sudden death.
- **Not done yet:** online rooms and a hub area, which would follow sections 10 and 12 (online rooms, the hub).

## 12. Wobbly Hub

- `wobbly-hub.html` is the front door: a side-scrolling night plaza where everyone walks around as their blob (volleyball movement), with one area per game.
- **Joining:** hold S / ↓ (or PLAY on touch) inside an area to open that game on top of the hub. You join a lobby room someone in the hub is hosting, or create one.
- **Launch URL:** games are opened as `<game>.html?hub=1&name=..&skin=..&hat=..&boots=..&acc=..&join=CODE` (or `&create=1`). Every game must include the HUB LINK block (`build/hub_link.py`), which:
  - posts `{wobbly:1, type:'room', ...}` to the hub every second;
  - posts `{type:'left'}` when the player leaves, so the hub can close the game.
- **Networking:** `hub:<world>` carries presence only. `hub:<world>:u:<uid>` carries one player's positions (10 per second while moving) and look/room (every 2 seconds). Migration: `supabase/migrations/20261106000000_hub_realtime.sql`.
- **Adding a game:** add one entry to `AREAS` in the hub (id, title, file, x0/x1, accent colour, ground). Area accents are not team colours: soccer `#2ecc71`, volleyball `#ff9f43`.
- `?world=<name>` opens a separate hub, for example for a private group. `?nettest` works the same as in the games.

## 12a. Wobble Clash (platform fighter)
- **File:** `wobble-clash.html`, built by `build/build_clash.py <out.html> [--test]` from `build/clash_template.html`. It is fully self-contained (no cosmetics pack). `--test` adds `window.__wc`.
- **Art:** comic-book style, not blobs. Each fighter is a head, torso and two-part arms and legs on a small skeleton, with thick ink outlines (`INK`), 3/4-view faces and four colour alts. Attacks swing the matching limb toward the hitbox using two-bone IK. Hits show ink starbursts and big words (POW!, BAM!). Stages have ink outlines and a halftone sky.
- **Core rule:** damage % raises knockback (`((p/10 + p*d/20) * 200/(w+100) * 1.4 + 18) * g/100 + b`). Launch speed = kb x 0.115, minus 0.25 per frame. Hitstun = kb x 0.4. Tune KOs to land at about 100-140%.
- **Controls:**
  - Keys 1: WASD, Space jump, F attack, E special, Left Shift shield, Q grab.
  - Keys 2: IJKL or arrows, H attack, U special, ; shield, O grab (numpad also works).
  - Every key can be remapped on the Controls screen (two keys per action, plus an "Up also jumps" toggle).
- **Forgiving combos:**
  - The grab key works on its own.
  - A direction tapped up to 6 frames before attack, or 3 frames after, is a smash. The same applies to specials.
  - Jump + attack together is a short-hop aerial.
  - A direction pressed just before shield still rolls.
  - In the air, Up + attack doesn't burn the double jump.
- **Fighters:** one move template scaled by power, reach and speed, plus four specials each. Every move names a `limb` for the art. New fighters need a `rec` (recovery height) so CPUs know when to use their up special.

## 12b. Wobbly Smash (3D arena badminton)
- **File:** `wobbly-smash.html`, built by `python3 -I build/build_smash.py build/node_modules/three/build/three.min.js wobbly-smash.html [--test]` from `build/smash_template.html` (three.js r160 inlined, like Wobble World 3D). `--test` adds `window.__ws` (`tick(n)`, `setAuto(true)` for CPU-vs-CPU, `solveShot`, `simLand`).
- **Court:** metres, net at z = 0, your team on +z. Half length `L` 7.5, half width `HW` 3.8, net 1.55. Glass side walls sit on the sidelines and bounce the shuttle; only past the back line is out.
- **Shuttle:** gravity 12 with quadratic drag `K` 0.06 (terminal speed ~14 m/s), so smashes are fast then float. `simStep` is the one physics step; the shot solver and the bots' prediction both run it, so predictions are exact.
- **Shots:** where the camera looks is where it goes (gold ring on their court). `solveShot` finds the launch for a target: clears and lifts search speed at fixed angles; drives and smashes search angle at fixed speed. Tap = clear, part charge = drive, full charge (0.75 s) on a high shuttle = smash.
- **Rules:** first to 7/11/15/21, win by 2 (cap +4); winner serves; 3 touches per side; set (E) pops it up toward the teammate nearest the net (or yourself).
- **Abilities:** power on 1 (Freeze, Blink, Overdrive, with cooldowns), ultimate on 2 from a meter filled by hits and points (Tremor, Swerve, Rally Banner). Bots get random ones.
- **Bots:** the teammate closest to where the shuttle drops claims it; claimers pick the highest reachable contact point on the predicted path, jump for high ones, aim at the open spot, and let obvious outs go. Difficulty is numbers in `DIFF`.
- **Progress:** level/XP and three rotating tasks saved under `wobblySmash.progress.v1`; settings under `wobblySmash.settings.v1`. The menu runs a live CPU match behind it.
- **In Wobble Town:** the same game is the `smash` minigame (`build/smash_js.txt` / `_css.txt` / `_html.txt`, `build/patch_town_game_smash.py`). There the players are town avatars holding a racket, the stadium is a group scaled by `SMS` (3 studs per metre) at (0, 3000), the entrance court is at (-226, -46), and it's online: everyone runs their own character, the host runs the bots and calls the points, and a hit is one `'L'` message (the shuttle is deterministic between hits; a tie on the sequence number goes to the host). The server lists `smash` in `GAMES`.
- **Standalone file not done yet:** online play.

## 13. Making a new Wobbly game (checklist)

1. Copy `wobbly-soccer.html`. Rename the title, the `<span>` word, `STORAGE_KEY`, `NET_STORE` and `GAME_ID`.
2. Replace the rules: goal or scoring checks, field drawing in `buildBackground()`, `scoredFor` / `simulatePlan` / `scorePlan` / `Bot.think` for the AI.
3. Keep the core move and physics values. Add at most one new move on the action key.
4. Add modes in the same shape, and banners and sounds for the new moments.
5. Update menu key hints, the online note and touch button labels.
6. Test:
   - CPU vs CPU at every level: no stuck balls, no long stalls, no runaway scores.
   - Every mode.
   - 2v2.
   - Online with `?nettest` in three tabs.
