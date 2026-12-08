# Balance

Balance rests on two things: a formula that prices every unit, and a bot that plays real matches. The
formula keeps units fair against each other. The bot keeps acts fair against the teams players will own.
Both are deterministic, so a balance test only changes result when content or rules change.

## Units: the power budget

`sim/power.ts` rates a unit at full upgrade as damage per second per cash spent, against `BASE_POWER`
(0.03 for a Rare). In that rating:

- Area counts through `areaFactor`. A circle of radius 3 reaches about 1.7 enemies, a full-range bolt
  about 0.85 per target.
- Set-ups (chill, stun, shock, armour break, void mark) are priced as a share of the unit's own damage,
  and priced high. Their value lands on partners, so a set-up unit must hit softly.
- Damage over time counts at the rate it adds while the unit keeps it topped up.
- Pay-offs count by how often their condition holds.
- Aura buffs count five times their size, because they lift a whole team.

Each rarity has a budget, and every damage unit must sit within ±10% of its own. A Legendary does about
55% more per cash than a Rare. That is felt, but a well-built Rare team still clears content.

| Rarity | Budget |
|---|---|
| Rare | 1.00 |
| Epic | 1.25 |
| Legendary | 1.55 |
| Mythic | 1.90 |
| Awakened (any unit) | the next rarity's budget |

Stash units (AJ & Harry) are priced twice. About 60% of the price buys a farm whose income goes into a stash on
the unit instead of the wallet (payback 5 to 8 waves a level, against 3 to 5 for Bo; the stash holds a few waves
of income and the owner harvests it by hand). The tree grows every second while a wave runs, at a wave's income
over a played-out wave (37 s), and each wave tops it up to at least that wave's income, so skipping never pays
less than a per-wave farm and the rating can keep counting income a wave. The other 40% buys the summoned fighter. `power()` in
`sim/power.ts` rates it like any unit, through its mechanics' `power` hooks (core/mechanics/): the stash adds a
half-full tree's share to each hit and prices only 40% of the cost as damage, and the summon counts only the
share of the time the fighter is out. `npm run power -- harry` prints the curve. Cash left in the tree is damage and cash taken out
is spending power, so the unit can't have both.

Farms are priced by payback instead: the cash a level costs, against what it returns. Early farm levels
pay back in about 3 waves and the last in about 6. Farm spending is a decision, not a free win. Supports
are priced by the aura value above.

## Acts: the calibration

Each act's `hp` is its enemy HP multiplier, set with the balance bot:

1. The reference team for the world (`sim/teams.ts: REFERENCE`) plays the act at the level a player is
   expected to have there (`EXPECTED_LEVEL`: 8, 20, 35, all at 2 stars).
2. A search finds the highest `hp` that team still beats (`sim/calibrate.ts: threshold`).
3. The act gets a share of that number, by its place in the world (`MARGIN`):

   | Act | 1 | 2 | 3 | 4 | 5 | 6 |
   |---|---|---|---|---|---|---|
   | Share | 0.50 | 0.58 | 0.66 | 0.72 | 0.78 | 0.82 |

   Early acts are comfortable, and the last is close.

To re-run it:

```bash
CALIBRATE=1 npx vitest run -c vitest.unit.config.ts src/client/games/defense/sim/calibrate.test.ts
```

It writes `calibration.txt` with the current and the suggested `hp` of every act. Copy the suggestions
you agree with into `content/worlds/*.ts`, then run the balance tests. A few shipped acts sit off the
suggestion: blossom-6 and two Skyfall acts were adjusted by hand after the boss HP changes, and the
balance tests are what they answer to.

Other numbers that shape difficulty, all in `core/`:

| Number | Value |
|---|---|
| HP growth per wave | 7.5% (`WAVE_HP_GROWTH`) |
| Hard | ×1.5 HP (`HARD_HP`) |
| Infinite | +11% a wave (`INFINITE_HP_GROWTH`) from 0.6 × the world's last act, a boss every 10 |
| Bosses | HP is the act's, without the per-wave growth (`bossHp`) |
| Prep before wave 1 | 20 s |
| Gap after a cleared wave | 4 s |
| Wave timeout | 30 s |
| Skipping a wave | pays a 15% bonus |
| Selling | refunds 50% |

## The balance tests

`sim/balance.test.ts` plays these, all with the bot (`sim/autoplayer.ts`). The bot places units where they
cover the most road, keeps farm spending under half of its defence, values anti-air once flyers turn up,
and upgrades what is worth the most.

| Test | What must hold |
|---|---|
| Starter | kenji, aya, bo at level 5 clear all of World 1 on Normal |
| Normal | every act is cleared by its world's reference team at the expected level |
| Hard | every act is cleared by the next world's reference team (level 50 for World 3) |
| Hard is harder | the reference team at its own level loses at least half of the Hard acts |
| Stash unit | AJ & Harry in Bo's slot (the bot summons and harvests for him) clears at least two thirds of all acts on Normal and Hard, and no more than 1.25 × what Rei does in the same slot |
| Archetypes | shatter, storm, blaze and steel (`ARCHETYPES`) each clear at least two thirds of all acts, and none clears more than 1.25 × the median |
| Challenges | each one is cleared by at least two teams on World 1 act 3 |
| Co-op | 1 to 4 players with reference teams all clear act 3 of each world |

When the archetypes were last run, they cleared:

| Archetype | Acts cleared |
|---|---|
| blaze | 18 of 18 |
| storm | 17 |
| steel | 15 |
| shatter | 12 (its gap is Skyfall's flyers) |

A failing test after a change usually means one of these:

- A unit fell outside its budget. Fix its numbers (the content test points at it).
- An act's HP no longer fits. Re-run the calibration for that world.
- An archetype lost a key unit's role. Check what it counters.

Players get more from levels (up to 50), stars, traits and mastery than the tests assume (2 stars, no
traits). Real players also aim better than the bot. The game ends up a little easier than the tests say,
on purpose.
