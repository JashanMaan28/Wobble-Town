# Wobble Defense: plan (draft for review)

An anime-style tower defense game for Wobble Town. It borrows the genre's mechanics from Roblox
games such as Anime Last Stand and Anime Adventures: place heroes beside a path, upgrade them with
cash earned during the match, survive waves, summon new heroes with gems. Every character, name,
map and picture is original. Nothing is copied from those games or from any anime.

The name "Wobble Defense" and the game id `defense` are placeholders until they are confirmed.

Status: **plan, nothing built yet.** Decisions taken so far are in section 7.

---

## 1. What the genre does (research summary)

| Mechanic | How the genre does it | What we take |
|---|---|---|
| Story mode | Worlds split into numbered acts (Anime Adventures: 6 acts per world), a boss in the last act, harder variants | 3 worlds × 6 acts, Normal and Hard for each act, a boss in act 6 |
| Infinite mode | Unlocked by clearing a world's story; waves scale forever; best wave is the score | Yes, one per world, best wave saved and shown on a leaderboard |
| In-match economy | Cash per wave and per kill; spend on placing and upgrading | Yes |
| Placement | Each unit has a cost and a cap on copies; some units go on ground, some on raised spots; uniques limited to one | Yes: `cost`, `maxPlaced`, `terrain: ground \| hill \| any` |
| Upgrades | 4 to 6 in-match upgrade levels per unit, cost rises each level | Yes, every unit has 5 upgrade levels written out in its data |
| Farm units | A unit that makes cash instead of damage | Yes, one of the 15 |
| Targeting | First / Last / Strongest / Closest, switchable per placed unit | Yes |
| Attack shapes | Single target, circle splash, cone, line, full-range | Yes, as data |
| Status effects | Burn, slow, stun, freeze, bleed; bosses resist some | Yes, as small composable effects |
| Gacha | Gems → summon; rarities; banners rotating; pity | Yes: 4 rarities, featured banner, soft and hard pity |
| Duplicates | Feed into stars / evolution | Yes: duplicates raise a unit's star level (small stat bonus) |
| Traits | Random rolled modifiers on a unit | Framework only in v1 (one reroll item later) |
| Co-op | Up to 4 players share a map and a base | Yes, in the first version |
| Lobby / hub | Players walk around a hub and on the map as their avatar | Yes: you walk the map as your own Wobble character and place units where you stand |

Sources consulted: guides at Gamezebo, Pocket Tactics, Prima Games, game.guide, bloxodes and
Sportskeeda on Anime Last Stand and Anime Adventures. Exact rates in those games are not
public and are not copied; our numbers come from the balance model in section 5.

---

## 2. How it fits Wobble Town

It is one minigame folder, `src/client/games/defense/`, following `src/client/games/README.md`:

- `def.ts` adds a building to the town (a pagoda-style gate) and lazy-loads the game.
- The game runs in its own scene (not `inTown`).
- **You play as your own character.** Each player walks the map as their Wobble avatar (the
  engine's `Character` and humanoid controller, third-person camera that follows you). To place a
  unit you pick it from your hotbar (1–6, or tap on touch); a ghost of it appears where you aim,
  within a reach radius of your character (tunable, about 25 studs), green where it may go and
  red where it may not. Click or tap to place. Walking up to any placed unit of yours and
  pressing E (or tapping it) opens its upgrade / sell / targeting card. Walking matters (you go
  where the trouble is) without being a chore.
- Enemies don't touch players: players can't block the path or be hurt. That keeps the game a
  tower defense and keeps co-op fair.
- **Solo and co-op, both in the first version** (up to 4 players), using the existing room and
  mesh (see section 3, "Co-op").
- Progress (units owned, gems, clears) is kept with `ctx.save` / `ctx.load`, which is the
  account's save when logged in and the browser's for a guest.
- Stats: `ctx.stats({ wins, w_defense, mins })`, plus a best-infinite-wave stat for leaderboards.

Platform limits that shape the design:

- **Save size:** the whole account save is 64 KB across every game. The defense save is kept
  compact (unit instances as short arrays) and capped at 120 owned units; target size under 8 KB.
- **Weak devices:** Chromebooks and phones are first-class. Enemies are instanced meshes, effects
  scale with the quality tier, and the logic runs on a fixed 60 Hz step independent of drawing.
- **The save is client-side.** A determined player could edit their own gems. Fine for a game
  among friends; noted in question 5.

---

## 3. Architecture

The rule that everything else follows: **content is data, the rules are pure functions, drawing
is separate.** Adding a unit, enemy, act or world means adding a data file, not touching the
engine.

```
src/client/games/defense/
  def.ts  index.ts  store.ts  hud.tsx  hud.css      the minigame contract (see games/README.md)

  core/                 pure TypeScript: no three.js, no DOM, no React. Deterministic.
    rng.ts              seeded random (same seed + same inputs = same match)
    state.ts            the match state: enemies, placed units, cash, base HP, wave, clock
    step.ts             one fixed tick: spawn → move → units attack → effects → deaths → rewards
    path.ts             enemies walk polylines; distance-along-path is how "first/last" is measured
    targeting.ts        First / Last / Strongest / Weakest / Closest, range and terrain checks
    attacks.ts          attack shapes: single, circle, cone, line, full-range, chain
    effects.ts          status effects (burn, bleed, slow, stun, freeze, armor break, buff aura)
    economy.ts          cash per wave, kill bounty, place / upgrade / sell prices
    placement.ts        where a unit may go: terrain, spacing, copy caps
    waves.ts            turns a wave description into spawn events
    commands.ts         everything a player can do, as plain objects (place, upgrade, sell,
                        target, skip-wave, use-ability). Used by UI, bots, tests and netcode alike.

  content/              data only. Each file exports one typed definition.
    rarities.ts         the rarity table (colour, rates, stat budget)
    units/<id>.ts       one file per unit (15 at launch)
    enemies/<id>.ts     one file per enemy type
    worlds/<id>/        world.ts (name, theme, unlock), map.ts (paths, slots, scenery), acts.ts
    banners.ts          which units are featured, and when
    index.ts            registries built from the folders above (import.meta.glob, like registry.ts)

  meta/                 progression outside a match, also pure
    save.ts             compact save format, versioned, with a migrate() step for old saves
    gacha.ts            summoning, pity, duplicates → stars
    rewards.ts          what a clear gives (gems, XP, first-clear bonus)
    progress.ts         unlocks: which acts, worlds, infinite modes and banners are open
    team.ts             the 6-unit loadout taken into a match

  view/                 three.js only; reads core state, never changes it
    scene.ts  mapBuild.ts  unitModel.ts  enemyModel.ts  fx.ts  rangeRing.ts  camera.ts

  ui/                   React screens shown before a match (play, summon, units, team)
  net/                  co-op: commands go to the sim, the sim sends snapshots and events
  player/               your avatar on the map: movement, aim ghost, reach, interact

  sim/                  balance tooling, run with vitest
    autoplayer.ts       a bot that plays a level with a given team
    balance.test.ts     asserts the balance targets in section 5

  docs/
    README.md           overview and map of the folder
    adding-a-unit.md    step by step, with a copy-paste template
    adding-an-enemy.md
    adding-a-world.md   map format, act format, how to tune a new act
    balance.md          the formulas, the budgets, and how to run the balance tests
```

### Why these frameworks are easy to extend

- **Units** are a typed object: base stats, `upgrades: UpgradeLevel[]`, `attack: AttackSpec`,
  `effects: EffectSpec[]`, optional `passive` and `ability`. A new unit with existing mechanics
  is one file. A new mechanic is one new `AttackSpec` or `EffectSpec` kind handled in one place.
- **Enemies** are the same: HP, speed, armor, bounty, `tags` (fast, armored, flying, boss) and
  optional `onDeath` / `aura` effects that reuse the effect system.
- **Acts** are a list of waves; a wave is a list of `{ enemy, count, interval, delay, path }`.
  Difficulty variants scale HP and cash by a multiplier instead of being written twice.
- **Maps** are polylines plus placement areas, with a theme name for scenery. The view builds
  them; the core only needs the polylines and areas.
- **Commands** are the single entry point for player actions, so the HUD, the autoplayer bot,
  the tests and the network all use the same code path. That is also what makes co-op cheap.
- **Saves** carry a version number and a migration step, so later additions (traits, new
  currencies) don't break existing saves.
- **Validation tests** check every content file: unique ids, upgrades cost more each level,
  stats inside the rarity's budget, every act winnable by the autoplayer. A broken new unit fails
  a test rather than shipping.

### Co-op

Written the way `games/README.md` requires: one match code that runs alone, as the sim, as a
player and as a watcher.

- **The sim owns the shared match:** enemies, waves, the base's HP, the clock, the end. It runs
  `core/step.ts`.
- **Players own their avatar and their own cash.** Each player brings their own 6-unit team.
  Placing, upgrading, selling, changing targeting and voting to skip a wave are sent as
  `core/commands.ts` objects to the sim (reliable), which checks them (enough cash, legal spot,
  copy cap) and applies them. Alone, the same commands are applied locally.
- **What goes over the network:** avatar positions (unreliable, about 20 a second, interpolated,
  like the other games); command results and wave events (reliable); a compact snapshot of
  enemies about 10 times a second (unreliable) that clients interpolate along the path, since an
  enemy's position is just "which path, how far along".
- **The sim leaving:** every client keeps the latest full state (from snapshots and events), so
  whoever becomes sim (`onSimChange`) carries on from there. Watchers get one full snapshot from
  `onWatcher`.
- **Scaling with players:** enemy HP × (1 + 0.65 × (players − 1)); each player earns the full
  per-wave cash for themselves; each player's copy caps are their own. Tested so 1 to 4 players
  clear the same acts with the same teams.
- **Rewards** are given to each player from their own save when the match ends; a player who
  leaves early gets nothing for that act.
- Skip wave is a vote: all players (solo: you) agree, which gives a small cash bonus.

---

## 4. Content for launch

### Worlds (3 × 6 acts, Normal + Hard, plus Infinite)

| World | Theme | Acts | New threats introduced | Boss (act 6) |
|---|---|---|---|---|
| 1. Blossom Vale | cherry-blossom village, one winding path | 1–6, 10 → 20 waves | basic, fast, tanky | Oni Warlord: high HP, slows nearby units' attacks |
| 2. Neon Undercity | rain and neon streets, two paths that merge | 1–6, 15 → 25 waves | armored (needs splash / armor break), shielded, splitters | Chrome Shogun: shield phases |
| 3. Skyfall Shrine | floating islands, two separate paths | 1–6, 20 → 30 waves | flying (only some units hit), healers, stun-resistant bosses | Eclipse Dragon: summons adds, immune to stun |

- 18 story acts × 2 difficulties = 36 clears, plus 3 Infinite modes.
- Unlock order: act N unlocks N+1; clearing act 6 opens the next world and that world's Infinite
  mode; Hard for an act opens once its Normal is cleared.
- World 2 needs a Rare or better splash unit; World 3 needs an anti-air unit. Both are possible
  from the free starter units, so no level is paywalled behind luck.

### Enemies (about 14)

3 to 4 per world plus 3 bosses: grunt, runner, brute, armored, shielded, splitter, flyer, healer,
and so on, each with a clear counter among the units.

### 15 units

Original characters drawn with the Wobble blocky avatar style. Roles chosen so every team choice
has a trade-off.

| # | Unit | Rarity | Role | Terrain | Attack | Signature |
|---|---|---|---|---|---|---|
| 1 | Kenji, Wandering Blade | Rare | Starter DPS | ground | single, melee | cheap and reliable |
| 2 | Aya, Shrine Archer | Rare | Starter ranged | hill | single, long range | hits flyers |
| 3 | Bo, Market Merchant | Rare | Farm | any | none | +cash each wave |
| 4 | Mina, Frost Apprentice | Rare | Control | ground | circle | slows |
| 5 | Taro, Iron Monk | Rare | Tank / stun | ground | circle, melee | short stuns |
| 6 | Rei, Shadow Ninja | Epic | Single-target | ground | single | bleed, prefers Strongest |
| 7 | Hana, Ember Mage | Epic | Splash | hill | circle | burn |
| 8 | Gorou, Thunder Fist | Epic | Line damage | ground | line | chain to a second target |
| 9 | Yuki, Spirit Caller | Epic | Support | any | none | buff aura: +attack speed nearby |
| 10 | Sora, Sky Gunner | Epic | Anti-air | hill | cone | bonus vs flying |
| 11 | Ryuu, Dragon Lancer | Legendary | Boss killer | ground | line | armor break |
| 12 | Kaede, Storm Empress | Legendary | Map-wide | hill | full range | periodic lightning |
| 13 | Daichi, Mountain King | Legendary | Crowd control | ground | circle | ground slam knock-back |
| 14 | Akari, Dawn Celestial | Mythic | Hybrid support | any | circle | buff aura + burn, 1 copy max |
| 15 | Zero, Void Sovereign | Mythic | Late-game carry | ground | cone | delete-tier damage, 1 copy max, slow to set up |

Names are suggestions; all of them are original.

### Gacha

| Rarity | Rate | Units |
|---|---|---|
| Rare | 72% | 5 |
| Epic | 24% | 5 |
| Legendary | 3.5% | 3 |
| Mythic | 0.5% | 2 |

- 1 summon = 50 gems, 10 summons = 450 gems.
- **Featured banner:** two units are featured and take half of their rarity's share. The banner
  rotates every few hours from the clock, so every player sees the same banner without a server.
- **Pity:** Epic or better guaranteed in every 10-pull. Legendary or better guaranteed by 60
  summons. A Mythic guaranteed by 200. Counters are saved and shown on the summon screen.
- **Duplicates** raise a unit's star level, up to 5★: +4% stats per star. Big enough to feel,
  small enough that a 1★ Legendary still beats a 5★ Rare.
- **New players** start with Kenji, Aya and Bo, plus enough gems for one 10-pull.
- **Earning gems:** about 60 on first clear of a Normal act, 90 on Hard, 10–20 on a repeat,
  plus Infinite wave milestones. Target: a 10-pull every 4 to 6 levels played. No real money.

---

## 5. Balance model

Balance is set with formulas and checked by tests, not by guessing per unit.

- **Power budget:** each unit gets a budget of "damage per second per cash spent" by rarity
  (Rare 1.0, Epic 1.25, Legendary 1.55, Mythic 1.9) at full upgrade, with modifiers for
  range, splash, effects and copy cap. A unit's numbers are derived from the budget and its
  role, and a test fails if any unit is more than 10% outside it.
- **Upgrade curve:** each level costs about 1.45× the last and gives about 1.3× the power, so
  upgrading is always worth it but placing a second unit stays a real choice.
- **Enemy HP curve:** wave HP grows about 9% per wave inside an act and about 1.35× per act;
  Hard is 1.7× HP and 1.3× cash. Infinite grows about 12% per wave with no cap.
- **Economy:** starting cash and per-wave cash are tuned so the first unit goes down before
  wave 1 reaches the halfway point, and a full upgrade on a main unit is affordable around the
  middle of an act.
- **Autoplayer tests** (`sim/balance.test.ts`) play every act with fixed teams:
  - the three starter units alone clear World 1 Normal;
  - a team of only Rares (1★) clears every Normal act;
  - every Hard act needs at least one Epic;
  - no single unit alone clears a World 2 or 3 act;
  - a full Mythic team doesn't clear World 3 Hard before wave 30 of Infinite (so there is a
    ceiling to chase).
  These run headless in a second or two each because the core is deterministic and has no
  drawing.

---

## 6. Build order

Each phase ends playable, tested and committed.

1. **Core.** State, tick, paths, targeting, attacks, effects, economy, waves, commands. Unit tests.
2. **First playable.** World 1 act 1, the five Rares, a simple map view, the in-match HUD
   (cash, wave, place/upgrade/sell, targeting, skip wave). Solo.
   Your character walks the map; place by aiming within reach.
3. **Co-op.** Commands through the sim, snapshots, avatars, sim handover, watchers, player
   scaling. Done early so every later feature is built co-op from the start.
4. **Meta.** Save format, gems, summon screen with pity, unit list, team picker, act select,
   rewards. Starter flow for a new player.
5. **Content.** All 15 units, all enemies, Worlds 2 and 3, bosses, Hard, Infinite.
6. **Balance.** Autoplayer, budget tests, tuning pass across every act, for 1 to 4 players.
7. **Polish and docs.** Effects, sound, phones and low quality, browser tests, the docs
   folder, the README of the repo.

---

## 7. Decisions

| Question | Decision |
|---|---|
| Where it lives | A Wobble Town minigame, `src/client/games/defense/`, entered from a building in the town |
| Co-op | In the first version, up to 4 players |
| Camera and controls | You walk the map as your own Wobble character and place units where you aim, within reach |
| Cheating | Saves stay client-side for now (checked for impossible values on load); the save format leaves room to move summoning to the server later |
| Name | Open: "Wobble Defense" is a placeholder |
