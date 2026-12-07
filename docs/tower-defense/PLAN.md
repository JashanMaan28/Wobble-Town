# Wobble Defense: plan

An anime-style tower defense game for Wobble Town. It borrows the genre's mechanics from Roblox
games such as Anime Last Stand and Anime Adventures: place heroes beside a path, upgrade them with
cash earned during the match, survive waves, summon new heroes with gems. Every character, name,
map and picture is original. Nothing is copied from those games or from any anime.

The game is called **Wobble Defense**; its id is `defense`.

Status: **being built.** The research behind it is in [`RESEARCH.md`](RESEARCH.md).
Decisions and open questions are in section 11.

---

## 1. Design pillars

From the research (RESEARCH.md, section 3), four rules every system below follows:

1. **Enemies ask questions, units answer them.** Every enemy trait has at least two answers among
   the 15 units, at least one of them Rare or Epic. Each world introduces new questions one act
   at a time.
2. **Units set up and pay off.** Most units either put a state on enemies (chilled, stunned,
   shocked, burning, bleeding, armor broken) or hit harder against a state. A team that pairs
   them beats a pile of strong units.
3. **Playing oddly pays.** Feats, Heat, challenges, hot units and mastery all reward teams and
   choices the player wouldn't make by default, and they give low-rarity units jobs that only
   they do best.
4. **Small, legible numbers.** No multiplier is allowed to dwarf the choice of role. Every bonus
   goes into a named bucket with a stated cap, and the game shows final numbers.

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
  pressing E (or tapping it) opens its upgrade / sell / targeting card.
- Enemies don't touch players: players can't block the path or be hurt.
- **Solo and co-op (up to 4 players), both in the first version,** using the existing room and
  mesh (section 4, "Co-op").
- Before a match, a hub screen (React) for Play, Summon, Units, Team, Quests and Feats.
- Progress is kept with `ctx.save` / `ctx.load` (the account when logged in, the browser for a
  guest). Stats with `ctx.stats` for leaderboards (best Infinite wave per world, highest Heat).

Platform limits that shape the design:

- **Save size:** the whole account save is 64 KB across every game. The defense save is compact
  (unit instances as short arrays) and capped at 150 owned units; target under 10 KB.
- **Weak devices:** enemies are instanced meshes, effects scale with the quality tier, and the
  rules run on a fixed 60 Hz step independent of drawing.
- **The save is client-side** (accepted, section 11): checked for impossible values on load.

---

## 3. The match

### Units in a match

| Property | Rule |
|---|---|
| Team | 6 slots. Each player brings their own team. |
| Cost | Cash to place; each upgrade costs more. |
| Placement cap | 1 to 5 copies per unit, per player. A balance lever as strong as damage. |
| Terrain | **Ground** (on the ground beside the path), **Hill** (on raised spots), **Any**. Some units become **Hybrid** (can hit flyers) at an upgrade. |
| Who hits flyers | Hill units and Hybrid units only. |
| Upgrades | 6 per unit. **Power spikes at upgrade 3 and upgrade 6**: a new effect, a new shape, Hybrid, or a bigger aura. Between spikes, numbers grow. |
| Targeting | First, Last, Strongest, Weakest, Closest; changed per placed unit. |
| Selling | 50% of everything spent; farm units 25%. |
| Damage school | **Physical** or **Magic**. Buffs, debuffs and resistances refer to schools. |
| Element | Fire, Frost, Storm, Shadow, Light, or none. Elements decide which status effects a unit applies, and matter against the few enemies that carry an element. |

### Status effects (the synergy engine)

Every effect is data (`EffectSpec`) handled in one place (`core/effects.ts`).

| Effect | Applied by | What it does | Limits |
|---|---|---|---|
| Chill | Frost | slow 25% for 3 s; the 3rd Chill within 4 s **Freezes** for 2 s | Freeze: 10 s cooldown per enemy |
| Stun | Physical control | stopped for 1.2 s, takes +10% damage meanwhile | 8 s cooldown per enemy |
| Burn | Fire | 1.2× the hit over 6 s | one burn per unit kind; different kinds stack |
| Bleed | Shadow | 1.4× the hit over 6 s, **stops regeneration** | one per unit kind |
| Shock | Storm | a mark for 5 s. A Storm hit on a Shocked enemy **detonates** it: +80% of that hit, and arcs to 1 nearby enemy | 1 detonation per 2 s per enemy |
| Armor Break | Physical lance | +20% Physical damage taken for 8 s | |
| Void Mark | Void | +15% damage taken from every source for 6 s | |
| Knockback | heavy Physical | pushed back 4 studs along the path | 12 s cooldown per enemy; bosses immune |

Bosses take control (stun, freeze, slow, knockback) at 30% strength. Some enemies are immune.

**Pay-offs** are written on units, not effects: "+40% against stunned or frozen", "detonates
Shock", "+35% to every burn in range", "+50% against flyers". That keeps the effect list short
and puts the interesting combinations on the characters.

### Stacking rules (shown in the unit card)

```
damage = base(upgrade level)
       × (1 + level bonus) × (1 + star bonus)
       × (1 + trait + mastery)                         own bonuses
       × (1 + ally buffs)          cap +60%            from supports; same kind of unit: highest only
       × (1 + enemy amplifiers)    cap +50%            stun, Armor Break, Void Mark, ...
       × matchup                                       element counter ×2 or ×0.5, only on enemies with an element
       × pay-off bonus                                 e.g. +40% against stunned
```

Everything inside one bucket adds; buckets multiply. No critical hits in the first version (they
add randomness and a stat layer without adding a decision).

### Economy in a match

- Starting cash and cash per wave per player; kill cash to whoever's unit dealt the killing blow,
  plus a small share to every player (so co-op support players aren't starved).
- **Farm** (Bo): income each wave. Target payback: about 3 waves for each early upgrade, about
  6 waves for the last one, so the last upgrade only pays on long acts.
- **Skip wave:** everyone votes; skipping early gives a small cash bonus.
- Base HP: 100. Each enemy that reaches the gate takes away HP by its size.

### Enemy traits (the questions)

| Trait | Effect | Answers (units) | First seen |
|---|---|---|---|
| Fast | quick, low HP | Mina (Chill), Aya (range), Kaede | World 1, act 1 |
| Tank | lots of HP, slow | Ryuu, Rei, Kenji | World 1, act 2 |
| Regen | heals 2% HP a second | Rei (Bleed stops it), burst damage | World 1, act 4 |
| Splitter | 2 small ones on death | Hana, Taro, Daichi (splash) | World 1, act 5 |
| Shielded | shield loses 1 point per **hit** (5 points) | Sora (3 pellets), Gorou (line), Kaede (many bolts) | World 2, act 1 |
| Armored | takes half from full-range and circle splash | Ryuu, Rei, Kenji (single, line) | World 2, act 2 |
| Fireborn | immune to Chill and Freeze; Frost does half; Burn doesn't apply | Taro (Stun), Storm units | World 2, act 4 |
| Flying | only Hill and Hybrid can hit it | Aya, Sora, Hana; Hybrid upgrades | World 3, act 1 |
| Frostborn | Fire does ×2, everything else ×0.75 | Hana, Akari | World 3, act 2 |
| Healer | heals nearby enemies 3% a second | focus fire (Strongest/First), Rei's Bleed, Knockback away from the group | World 3, act 4 |
| Boss | huge HP; 30% control strength; phases | Ryuu (Armor Break), Zero, Kaede | act 6 of each world |

---

## 4. Architecture

The rule that everything else follows: **content is data, the rules are pure functions, drawing
is separate.** Adding a unit, enemy, act, world, effect, modifier, feat or quest means adding a
data entry, not touching the engine.

```
src/client/games/defense/
  def.ts  index.ts  store.ts  hud.tsx  hud.css      the minigame contract (see games/README.md)

  core/                 pure TypeScript: no three.js, no DOM, no React. Deterministic.
    rng.ts              seeded random (same seed + same commands = same match)
    state.ts            the match state: enemies, placed units, cash per player, base HP, wave, clock
    step.ts             one fixed tick: spawn → move → effects → units attack → deaths → rewards
    path.ts             enemies walk polylines; distance along the path decides First / Last
    targeting.ts        target priorities, range, terrain (ground / hill / hybrid vs flying)
    attacks.ts          shapes: single, circle, cone, line, full range, chain, multi-hit
    effects.ts          the status effects above, cooldowns per enemy, immunities
    damage.ts           the stacking rules above, in one function, with tests
    economy.ts          cash per wave, kill cash, place / upgrade / sell prices, farms, skip bonus
    placement.ts        where a unit may go: terrain, spacing, caps, reach from your character
    waves.ts            turns a wave description into spawn events
    modifiers.ts        match modifiers (challenges, Heat curses, map rules) as data-driven hooks
    commands.ts         everything a player can do, as plain objects. Used by UI, bots, tests and net.

  content/              data only. Each file exports one typed definition.
    rarities.ts         the rarity table (colour, summon rates, power budget)
    units/<id>.ts       one file per unit (15 at launch)
    enemies/<id>.ts     one file per enemy type
    worlds/<id>/        world.ts (name, theme, unlock, map rule), map.ts, acts.ts
    modifiers.ts        challenge modifiers and Heat curses
    feats.ts            feat templates (section 7)
    quests.ts           daily and weekly quest templates
    traits.ts           the trait table (section 6)
    banners.ts          which units are featured, and when
    index.ts            registries built from the folders above (import.meta.glob, like registry.ts)

  meta/                 progression outside a match, also pure
    save.ts             compact, versioned save with a migrate() step for old saves
    gacha.ts            summoning, pity, duplicates → stars → Echoes
    levels.ts           unit XP and levels
    mastery.ts          takedowns per unit, mastery tiers and perk choices
    traits.ts           rolling traits
    awaken.ts           awakening (section 6)
    rewards.ts          what a match gives: gems, gold, XP, materials, Heat and hot-unit bonuses
    progress.ts         unlocks: acts, worlds, Hard, Infinite, challenges
    rotation.ts         what the clock says is on now: banner, challenges, hot units (same for everyone, no server)
    quests.ts           quest progress and claiming
    team.ts             the 6-unit loadout

  view/                 three.js only; reads core state, never changes it
  player/               your avatar on the map: movement, aim ghost, reach, interact
  ui/                   React hub screens: play, summon, units, team, quests, feats
  net/                  co-op: commands to the sim, snapshots and events back

  sim/                  balance tooling, run with vitest
    autoplayer.ts       a bot that plays an act with a given team and a simple placement plan
    archetypes.ts       the reference teams (section 8)
    balance.test.ts     the balance targets (section 8)
    content.test.ts     checks every content file (ids, budgets, counters exist, ...)

  docs/
    README.md           overview and map of the folder
    adding-a-unit.md    step by step, with a template, and how to give it a set-up or pay-off
    adding-an-enemy.md  including "which units answer it" (a test enforces at least two)
    adding-a-world.md   map format, act format, introducing a new trait, tuning a new act
    adding-a-mode.md    modifiers, feats, quests, rotations
    balance.md          the formulas, budgets, stacking rules, and how to run the balance tests
```

### Why these frameworks are easy to extend

- **Units** are typed objects: base stats, `upgrades[6]` (each may add an effect, change shape,
  make the unit Hybrid or change an aura), `school`, `element`, `applies: EffectSpec[]`,
  `payoffs: PayoffSpec[]`, optional `aura` and `ability`. A new unit using existing mechanics is
  one file. A new mechanic is one new `EffectSpec` or `PayoffSpec` kind in one place.
- **Enemies** are the same: HP, speed, size, cash, `traits`. Traits are data with hooks into
  `effects.ts` and `damage.ts`.
- **Acts** are lists of waves; a wave is a list of `{ enemy, count, gap, delay, path }`. Hard is
  a multiplier on the same waves.
- **Modifiers** (challenges, Heat curses, map rules) are one structure: a list of hooks
  (`enemyHp`, `enemySpeed`, `cost`, `range`, `slots`, `banEffects`, `banFarms`, ...) plus a
  reward bonus. A new challenge is a data entry.
- **Feats and quests** are templates with parameters checked against a **match report** (what
  happened in the match: units used, leaks, placements, effects applied, Heat, ...). A new feat
  is one predicate over the report.
- **Commands** are the single entry point for player actions, so the HUD, the autoplayer, the
  tests and co-op all use the same path.
- **Content tests** reject a broken addition: duplicate ids, upgrades that get cheaper, stats
  outside the rarity budget, an enemy trait with fewer than two answering units, an act the
  autoplayer can't clear.

### Co-op

One match code runs alone, as the sim, as a player and as a watcher (`games/README.md`).

- **The sim owns the shared match:** enemies, waves, base HP, the clock, the end.
- **Players own their avatar and their own cash.** Placing, upgrading, selling, targeting and
  skip votes go to the sim as `commands.ts` objects (reliable); the sim checks and applies them.
  Alone, the same commands are applied locally.
- **Over the network:** avatar positions (unreliable, about 20 a second, interpolated); command
  results and wave events (reliable); a compact enemy snapshot about 10 a second (unreliable,
  "which path, how far along, HP"), interpolated by clients.
- **The sim leaving:** every client holds the latest full state, so whoever becomes sim carries
  on. Watchers get a full snapshot from `onWatcher`.
- **Scaling:** enemy HP × (1 + 0.65 × (players − 1)); each player has their own cash and caps.
- **Teamwork is built in:** supports (Yuki, Daichi, Akari, Bo's discount) and amplifiers (Armor
  Break, Void Mark, Stun) work on **every player's** units, so a Physical player and a Magic
  player each want the other's support. Party bonus: +10% rewards when playing with others.

---

## 5. The 15 units

Original characters drawn in the Wobble blocky avatar style. P = Physical, M = Magic. Caps are
copies per player. "Up 3" and "Up 6" are the power spikes.

| # | Unit | Rarity | School / element | Terrain | Cap | Shape | Role | Sets up | Pays off | Up 3 | Up 6 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Kenji, Wandering Blade | Rare | P | ground | 5 | single, melee | starter damage | | **+40% vs stunned or frozen** | longer reach | Hybrid (wind slash) |
| 2 | Aya, Shrine Archer | Rare | P | hill | 4 | single, long | anti-air, range | | +25% vs flyers | arrows pierce 2 | volley: 3 arrows |
| 3 | Bo, Market Merchant | Rare | none | any | 3 | none | farm | | | allies in range −10% upgrade cost | income +50% |
| 4 | Mina, Frost Apprentice | Rare | M / Frost | ground | 4 | circle | control | **Chill → Freeze** | | bigger circle | Freeze lasts 3 s |
| 5 | Taro, Iron Monk | Rare | P | ground | 4 | circle, melee | control, tank-buster | **Stun** | | stun every 3rd hit → every 2nd | Knockback on stun |
| 6 | Rei, Shadow Ninja | Epic | P / Shadow | ground | 4 | single | single-target | **Bleed** | bleeds on her target +50% | Hybrid (shuriken) | hits twice |
| 7 | Hana, Ember Mage | Epic | M / Fire | hill | 4 | circle | splash | **Burn** | ×2 vs Frostborn (element) | bigger circle | burn 1.6× |
| 8 | Gorou, Thunder Fist | Epic | M / Storm | ground | 3 | line, 2 hits | shields, chain | Shock | **detonates Shock** | 3 hits | detonation arcs to 2 |
| 9 | Yuki, Spirit Caller | Epic | M | any | 2 | none | Magic support | | | aura: **Magic units +20% damage** | +12% attack speed too |
| 10 | Sora, Sky Gunner | Epic | P | hill | 4 | cone, 3 pellets | anti-air, shields | | +50% vs flyers | 4 pellets | 5 pellets, wider cone |
| 11 | Ryuu, Dragon Lancer | Legendary | P | ground | 3 | line | boss killer | **Armor Break** | +30% vs bosses | Hybrid | Break +30% |
| 12 | Kaede, Storm Empress | Legendary | M / Storm | hill | 2 | full range, 3 bolts | map-wide | **Shock** | detonates Shock | 4 bolts | 6 bolts |
| 13 | Daichi, Mountain King | Legendary | P | ground | 2 | circle | Physical support | Knockback | | aura: **Physical units +20% damage** | slam stuns |
| 14 | Akari, Dawn Celestial | Mythic | M / Fire, Light | any | 1 | circle | Fire support | Burn | **every burn in range +35%** | aura +10% attack speed (all) | base +5 HP per wave |
| 15 | Zero, Void Sovereign | Mythic | M / Void | ground | 1 | cone | late carry | **Void Mark** | **+60% vs stunned, frozen or knocked back** | Hybrid | cone widens, mark 25% |

Schools: Physical 7 (Kenji, Aya, Taro, Rei, Sora, Ryuu, Daichi), Magic 6 (Mina, Hana, Gorou,
Kaede, Akari, Zero), support for Magic (Yuki) and a neutral farm (Bo).

### The synergies this roster is built around

| Team idea | Set-up | Pay-off | Support |
|---|---|---|---|
| **Shatter** | Mina (Freeze), Taro (Stun), Daichi (Knockback) | Kenji, Zero | Daichi (Physical) or Yuki (Magic) |
| **Storm chain** | Kaede (Shock on many) | Gorou (detonates, arcs) | Yuki |
| **Blaze** | Hana, Akari (Burn) | Akari (+35% to all burns) | Yuki |
| **Steel** | Ryuu (Armor Break), Taro (Stun) | Rei, Kenji, Sora | Daichi |
| **Starter** | Taro or Mina when pulled | Kenji | Bo for cash |

Each of these is meant to beat a team of the same cost made of the "best" single units, by a
margin the balance tests check (section 8). Every Rare has a lasting job: Mina and Taro are the
cheapest set-up in the game, Kenji the cheapest pay-off, Aya the only Rare that hits flyers, Bo
the only farm.

---

## 6. Progression

### Currencies (few, each with one job)

| Currency | From | Spent on |
|---|---|---|
| Gems | first clears, feats, quests, Infinite, challenges, mastery tier 1 | summons |
| Gold | every match | unit training (XP), trait rerolls (with Crystals) |
| Trait Crystals | challenges, Hard act 6, weekly quests | rerolling a unit's trait |
| Awakening materials | one per world, from act 6 drops and that world's challenges | awakening |
| Echoes | duplicates beyond 5★ | buying a chosen unit from the Echo shop |

### Layers of power on a unit (all bounded)

| Layer | How | Bonus | Why it's there |
|---|---|---|---|
| Level 1–50 | XP for units on your team after a match; gold buys training | +2% damage a level (+98% at 50) | playing; expected level per world is part of the balance tests |
| Stars 1★–5★ | duplicates | +4% a star (+20%) | pulling; small enough that rarity still leads |
| Trait | rolled on a new unit (most get none) and rerolled with Crystals + gold | see table | luck you can work towards |
| Mastery | takedowns (assists count) by that unit | 3 tiers, each a choice of 2 perks (about +8%) | **using** a unit; first tier of each unit gives 40 gems, so trying all 15 pays |
| Awakening | 5★, level 40, and a world's materials | a 7th upgrade and a stronger set-up or pay-off | the 5 Rares only: keeps the starters useful late |

**Traits** (rates add to 100%):

| Trait | Rate | Effect |
|---|---|---|
| Keen I / II / III | 15 / 10 / 5% | +5 / 8 / 12% damage |
| Swift I / II / III | 12 / 9 / 4% | −4 / 6 / 10% time between attacks |
| Far-sight I / II / III | 12 / 9 / 4% | +6 / 9 / 14% range |
| Thrifty | 8% | −12% place and upgrade cost |
| Scholar | 6% | +50% XP and mastery |
| Executioner | 3% | +25% damage to enemies under 25% HP |
| Bountiful | 2% | farm +15% income; others +10% kill cash |
| Giantslayer | 0.6% | +8% damage, +30% vs bosses |
| Ascendant | 0.3% | +20% damage, −8% attack time, +10% range |
| Lone Star | 0.1% | +60% damage, +15% range, **cap becomes 1** |

Lone Star is the research's "one-placement" trade made small: on a unit with a cap of 4 it lowers
total damage, but under Tower Limit or Small Squad it is the best trait in the game. It gives a
reason to keep and reroll units for specific modes.

### Summoning

| Rarity | Rate | Units |
|---|---|---|
| Rare | 72% | 5 |
| Epic | 24% | 5 |
| Legendary | 3.5% | 3 |
| Mythic | 0.5% | 2 |

- 50 gems a summon, 450 for ten.
- **Featured banner:** two units, rotating every 6 hours by the clock, so everyone sees the same
  one without a server. A featured unit takes half of its rarity's share.
- **Pity:** Epic or better in every 10-pull; Legendary or better by 60; Mythic by 200. Counters
  carry over between banners (unlike AA's) so no gems are wasted on a rotation.
- **Duplicates** → stars up to 5★, then Echoes (Rare 1, Epic 3, Legendary 10, Mythic 30). The
  Echo shop sells any unit: Rare 10, Epic 40, Legendary 150, Mythic 500. A slow, sure path to a
  wanted unit.
- **New players** start with Kenji, Aya and Bo and enough gems for one 10-pull.

### Gem budget (balance target)

| Source | Gems |
|---|---|
| First clears: 18 Normal × 60, 18 Hard × 90 | 2,700 |
| Feats: 54 × 25 | 1,350 |
| Mastery tier 1: 15 × 40 | 600 |
| **One-time total** | **4,650** (about 93 summons: past Legendary pity once, short of Mythic pity) |
| Daily quests | about 120 a day |
| Infinite | 3 a wave after wave 5, 300 a run at most; daily goals at waves 10/25/50: 30/60/100 |
| Challenges | 40 per new rotation cleared |

A player who clears the story and its feats sees most of the roster and has a good chance at one
Mythic; the Mythics are a goal, not a gate.

---

## 7. Modes and incentives to play differently

| Mode | Unlock | How it works | Gives |
|---|---|---|---|
| Story | — | 3 worlds × 6 acts, Normal and Hard | gems (first clear), gold, XP, act 6 drops |
| Infinite | the world's act 6 | waves without end; bosses of the world every 10 waves; per-world leaderboard | gems a wave (capped), daily goals, XP |
| Challenges | World 1 act 3 | three slots (one per world), each an act + a modifier, changing every 30 minutes by the clock | Trait Crystals, awakening materials, gems |
| Heat | an act's Normal clear | any act with curses you choose | reward bonus, Heat leaderboard |
| Feats | always | three goals per act | gems once each |

**Challenge modifiers** (data in `content/modifiers.ts`):

| Modifier | Effect | Favours |
|---|---|---|
| Tower Limit | at most 5 placements per player | strong single units, Lone Star |
| Skyborne | every enemy flies | Aya, Sora, Hana, Hybrids |
| Glass Gate | base has 1 HP; enemies −50% HP | control, range |
| Rush | enemies +40% speed | Chill, Knockback |
| Pricey | everything costs +40% | Bo, Thrifty |
| Nearsighted | range −25% | Kaede (full range), circles |
| Unshaken | no control effects | raw damage, DoT, Physical |
| Back to Basics | levels, stars, traits and mastery off | evens out rarity: the Rares' best day |

**Heat curses** (choose up to 4; bonus adds up, at most +150%):

| Curse | Effect | Bonus |
|---|---|---|
| Thin Wallet | −20% cash per wave | +20% |
| Thick Hides | +25% enemy HP | +25% |
| Hurried | +20% enemy speed | +20% |
| Fragile Gate | base HP ÷ 4 | +20% |
| Short Arms | −25% range | +25% |
| No Farms | farm units can't be placed | +30% |
| Unshaken | no control effects | +30% |
| Small Squad | only 3 of your 6 team slots | +35% |
| True Boss | +200% boss HP | +40% |

**Feats** are three per act, picked from templates with parameters (`content/feats.ts`):
no leaks; at most N different units; no farms; only Rares (or Rares and Epics); only Physical
(or only Magic); at most N placements; win at Heat ≥ N; skip at least N waves; win with a named
unit on the team. Every act has at least one feat a starter team can earn.

**Hot units:** three units a day (by the clock) give +50% XP and mastery and +20% gems while on
your team.

**Quests:** three daily (25 to 50 gems) and three weekly (150 gems) from templates: kill N, clear
N waves, clear waves with another player, apply N burns or freezes, win with a school-only team,
earn a feat, play a challenge.

**Map rules** (one per world, also modifiers): World 2 "Low Ceiling" has few hill spots; World 3
"Updraft" gives Hill units +15% range.

---

## 8. Balance model

Balance is set with formulas and checked by tests, not by guessing per unit.

- **Power budget:** each unit gets a budget of damage per second per cash at full upgrade by
  rarity (Rare 1.0, Epic 1.25, Legendary 1.55, Mythic 1.9), with set prices for range, splash,
  effects, auras and cap. A test fails if a unit is more than 10% outside its budget.
- **Set-up / pay-off pricing:** a set-up effect costs budget (its value is measured as the extra
  damage the reference pay-off gets from it); a pay-off unit's bonus is priced at about 60%
  uptime of its condition, so it is fair alone and strong when paired.
- **Upgrade curve:** each upgrade about 1.45× the cost of the last for about 1.3× the power;
  upgrades 3 and 6 add their spike on top.
- **Enemy HP:** +7.5% a wave inside an act, each act's multiplier calibrated by the bot, ×1.5 on
  Hard; Infinite +11% a wave. (Planned as +9%, ×1.35 per act, ×1.7 and +12%: see "As built" below.)
- **Expected unit levels** for the tests: World 1 at level 1–10, World 2 at 15–25, World 3 at
  30–40.

**Autoplayer tests** (`sim/balance.test.ts`) play every act headless with fixed teams:

- the three starter units clear World 1 Normal;
- an all-Rare team clears every Normal act at the expected levels;
- every Hard act needs at least one Epic;
- each archetype team (Shatter, Storm chain, Blaze, Steel) clears every Normal act, and on its
  favoured content beats a same-cost "strongest units" team by at least 15%;
- no archetype is more than 25% ahead of the median across all acts (no single best team);
- every challenge modifier is cleared by at least two archetypes;
- every enemy trait has at least two answering units (content test);
- every feat is earned by the autoplayer with some team;
- results for 1, 2, 3 and 4 players stay within 10% of each other.

These run in a second or two each because the core is deterministic and draws nothing.

---

## 9. Content for launch

### Worlds (3 × 6 acts, Normal + Hard, plus Infinite)

| World | Theme | Paths | Waves | New traits | Boss (act 6) |
|---|---|---|---|---|---|
| 1. Blossom Vale | cherry-blossom village | one winding path | 10 → 20 | Fast, Tank, Regen (act 4), Splitter (act 5) | Oni Warlord: heavy, regenerates in phase 2 |
| 2. Neon Undercity | rain and neon streets; Low Ceiling | two paths that merge | 15 → 25 | Shielded, Armored, Fireborn (act 4) | Chrome Shogun: shield phases |
| 3. Skyfall Shrine | floating islands; Updraft | two separate paths | 20 → 30 | Flying, Frostborn, Healer (act 4) | Eclipse Dragon: lands, then flies in phase 2; summons |

18 story acts × 2 difficulties, 3 Infinite modes, 3 challenge slots, Heat on every act.

### Enemies (about 15)

Four or five per world plus three bosses, each built from the traits in section 3.

---

## 10. Build order

Each phase ends playable, tested and committed.

1. **Core.** State, tick, paths, targeting, attacks, effects, damage stacking, economy, waves,
   modifiers, commands. Unit tests.
2. **First playable.** World 1 act 1, the five Rares, the map view, your character placing by
   aim, the in-match HUD. Solo.
3. **Co-op.** Commands through the sim, snapshots, avatars, sim handover, watchers, scaling.
4. **Meta.** Save, gems, summon with pity and Echoes, levels, team, act select, rewards, match
   report, feats. Starter flow.
5. **Content.** All 15 units, all enemies, Worlds 2 and 3, bosses, Hard, Infinite.
6. **Modes.** Challenges, Heat, quests, hot units, traits, mastery, awakening.
7. **Balance.** Autoplayer, archetypes, budget tests, tuning for 1 to 4 players.
8. **Polish and docs.** Effects, sound, phones and low quality, browser tests, the docs folder.

---

## 11. Decisions and open questions

| Question | Decision |
|---|---|
| Where it lives | A Wobble Town minigame, `src/client/games/defense/`, entered from a building in the town |
| Co-op | In the first version, up to 4 players |
| Camera and controls | You walk the map as your own Wobble character and place units where you aim, within reach |
| Cheating | Saves stay client-side for now (checked on load); the format leaves room to move summoning to a server later |
| Name | Wobble Defense |
| Awakening | Only the 5 Rares awaken |
| First version | Everything in sections 5–7 |
| Units | The 15 in section 5 now; custom units added later through `content/units/` |
| Gem and summon numbers | As in section 6, tuned during the balance phase |

Nothing is open.

---

## As built (first version)

The first version follows this plan. Where the build differs, it is listed here, and the game's own
docs (`src/client/games/defense/docs/`) describe what is there now.

- **Name and id:** Wobble Defense, game id `defense`, entered through a torii gate in the plaza's
  north-east garden.
- **Awakening:** only the five Rares awaken. The material each one needs is set on the unit
  (`awaken.mat`).
- **Enemy HP:**
  - +7.5% a wave, not +9%. With +9% the last waves outgrew every team.
  - Hard is ×1.5, not ×1.7.
  - Each act's multiplier is calibrated by the bot (`sim/calibrate.ts`) instead of ×1.35 per act.
  - Bosses don't take the per-wave growth.
  - Wave budgets are kept low, so HP rather than crowd size carries difficulty.
- **Challenges softened** to pass the "two teams clear it" test: Glass Gate is −50% enemy HP (not
  −30%), and Nearsighted is −25% range (not −33%).
- **Co-op:** the sim runs the match and sends snapshots about ten times a second. Everyone else copies
  them into a real State of their own, so a new sim keeps stepping the copy it already has
  (`net/mirror.ts`).
- **Balance tests** as implemented (`sim/balance.test.ts`):
  - Hard is checked as "cleared by the next world's reference team, and lost at least half the time
    by this world's team at its own level". The planned rule was "needs an Epic".
  - Archetypes must clear at least two thirds of all acts, not every act, and none may be more than
    1.25× the median. Shatter is the weakest, at 12 of 18, because of Skyfall's flyers.
  - Co-op checks that 1 to 4 players all clear, rather than results within 10%.
  - Not yet automated: "every feat is earned by the bot", and the 15% archetype edge over a
    strongest-units team.
- **Gems and summons:**
  - 450 starting gems.
  - 50 a pull, 450 for ten.
  - 72 / 24 / 3.5 / 0.5% rates.
  - Pity: an Epic in every ten-pull, a Legendary by 60, a Mythic by 200.

