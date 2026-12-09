# Wobble Defense

A co-op tower defense minigame for Wobble Town, inspired by the Roblox anime tower defense games (see
`docs/tower-defense/RESEARCH.md` and `PLAN.md` at the repository root). Every character, name and picture
is our own.

You summon a team of six units, walk the map with your own Wobble character, place units by the road,
and upgrade them with the cash the waves pay while the enemies march on the gate. Up to four people play
one match together. Between matches you train units, reroll their traits, earn mastery perks and awaken
the five Rares.

## Where things are

```
defense/
  def.ts, index.ts      the game's definition (main bundle) and its code chunk
  match.ts              the scene: hub and match, placing units, effects, network
  hud.tsx, hud.css      every screen: hub panels, match bar, hotbar, unit card, results, summon reveal
  store.ts              what the HUD shows and the buttons it calls (match.ts fills them in)
  manager.ts            the Unit Manager's rows and its autopilot (pure: reads a State, match.ts issues the commands)
  core/                 the rules. Pure and deterministic: no three.js, no DOM, no clock, no Math.random
    defs.ts             the shapes of all content (units, enemies, worlds, modifiers)
    sim.ts              createState / step: one tick of the match
    commands.ts         place / upgrade / sell / target / skip, checked and applied
    damage.ts, effects.ts, targeting.ts, placement.ts, economy.ts, waves.ts, stats.ts, rules.ts
  content/              the data. One file per unit, enemy and world, picked up automatically
    units/ enemies/ worlds/
    modifiers.ts        challenge twists, Heat curses, world rules
    feats.ts quests.ts traits.ts mastery.ts
  meta/                 everything between matches: save, summons, unit progression, rewards, rotations
  net/                  co-op: the message protocol and the snapshot mirror
  view/                 three.js: unit and enemy models, the map
  sim/                  balance tooling: power ratings, the balance bot, its teams, calibration
  docs/                 you are here
```

## How a match runs

`core/sim.ts` owns the match. `createState(opts)` builds it from a world, an act (or `null` for Infinite),
the players' teams and the rules. `step(state, 1/30)` advances it one tick. Players change it only through
`applyCommand(state, cmd)`. Everything that happens goes into `state.events` for the view and the sounds.

The rules know nothing about rendering. `match.ts` steps the core, draws `state` and turns input into
commands. The balance bot (`sim/autoplayer.ts`) plays the very same core with no graphics at all.

## Co-op

The room's sim (the Wobble Town mesh decides who) runs the authoritative `State`. About ten times a
second it sends a snapshot (`net/mirror.ts: snapshot`): enemies, cash, the wave, and the units when they
change. Everyone else keeps a real `State` of their own and copies each snapshot into it
(`applySnapshot`), so the view reads one kind of State everywhere. Commands from other players go to the
sim, which checks them like its own. If the sim leaves, the mesh picks a new one: it calls `takeOver`,
which rebuilds the spawns still due this wave, and keeps stepping the mirror it already has. Someone who
drops in mid-match gets the cash of the waves so far (`addPlayer`).

Rewards are worked out on each player's own machine from the sim's final report (`meta/rewards.ts`).
Saves are client-side (`ctx.save`), so cheating is possible. That is accepted for now.

## Guides

- [Adding a unit](adding-a-unit.md)
- [Adding an enemy](adding-an-enemy.md)
- [Adding a world or an act](adding-a-world.md)
- [Adding a mode, challenge, curse, feat or quest](adding-a-mode.md)
- [Balance: how the numbers were set and how to check them](balance.md)
- [Unit workflow tickets: known problems, for the rebuild](unit-workflow-tickets.md)

## Tests

```bash
npx vitest run -c vitest.unit.config.ts src/client/games/defense
```

- `core/core.test.ts` covers the rules.
- `content/content.test.ts` checks every unit, enemy and world. That includes each unit's power budget.
- `meta/meta.test.ts` covers summons, pity, progression and rewards.
- `net/net.test.ts` covers the co-op mirror.
- `sim/balance.test.ts` plays real matches with the balance bot. It is the one to watch after a content change.

## The Unit Manager

`M` (or UNITS on touch) opens a list of every unit I have placed. Each row does what the unit card does
(upgrade, upgrade as far as my cash goes, sell, target, ability, harvest, show me) and shows the cooldowns;
bulk buttons do the same for every row shown. The autopilot (upgrade, abilities, harvest, skip) runs on my
own machine and sends the very same commands the buttons send, one at a time and spaced out, so the sim checks
them like any other and it works the same alone, as the sim and as a mirror. Its settings are kept on the account
(`wobbleTown.defense.auto`); placed units start held, so auto-upgrade only touches the ones
put in it (the robot switch, or Focus, which also puts a unit in). Those per-unit switches last one match. `manager.test.ts` covers it.

## The numbers players see

| | |
|---|---|
| Starting gems | 450 (one ten-pull) |
| Summon | 50 gems, ten for 450 |
| Rates | Rare 72%, Epic 24%, Legendary 3.5%, Mythic 0.5% |
| Pity | an Epic in every ten-pull, a Legendary within 60 pulls, a Mythic within 200 |
| Featured | half of all pulls of a rarity go to its featured unit; the banner turns every 6 hours |
| Duplicates | +1 star up to 5, then Echoes, which buy any unit of that rarity |
| First clear | 60 gems on Normal, 90 on Hard |
| Feats | 25 gems each, three per act |
| Unit levels | 1 to 50, trained with XP from matches or with gold |
| Awakening (Rares only) | 5 stars, level 40, 10 of a world's material, 5000 gold |
