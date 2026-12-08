# Adding a world or an act

A world is one file in `content/worlds/`, picked up automatically. Worlds are played in `index` order
(0, 1, 2, …): a world's first act opens when the world before it is finished, so keep the indexes
contiguous. Copy `skyfall.ts` as a start.

## The map

```ts
map: {
    id: 'lotus',
    paths: [[[-48, 0], [0, 0], [0, 20], [48, 20]]],  // each path from where enemies enter to the gate; [x, z]
    pathHalf: 2.5,                                    // half the road's width: nothing is placed on it
    hills: [{ x0, z0, x1, z1 }],                      // raised pads for Hill units
    blocked: [{ x0, z0, x1, z1 }],                    // houses, water: nothing goes here
    bounds: { x0: -50, z0: -32, x1: 50, z1: 30 },     // the playable area
    spawn: [0, 26],                                   // where players stand at the start
},
```

- Several paths make a forked map. Enemies alternate paths group by group, and every path must end at the gate.
- Keep hills off the road, inside the bounds and clear of blocked ground. A content test checks this.
- A map about 100 × 60 suits four players.
- `view/mapView.ts` draws the ground, the road, the hills, the gate and portals from this data. It adds
  a few houses and scenery per world id. A new world gets the plain set until you add a branch there.

## The world

```ts
id: 'lotus', index: 3, name: 'Lotus Marsh', blurb: 'One line for the Play panel.',
rule: 'updraft',                       // optional: a modifier on every match here (content/modifiers.ts)
material: { id: 'lotus', name: 'Lotus Seed', col: '#...' },   // act 6, challenges and awakening use it
look: { ground, ground2, path, hill, sky: [top, bottom], fog, accent },
cash: { start: 1300, wave: [280, 45] },  // starting cash; after each wave: first number + second × (wave-1)
infinite: { pool: [...], bosses: ['...'] },
acts: [ ... ],
```

## Acts

```ts
{
    id: 'lotus-1', name: 'Reed Path', waves: 12,
    hp: 3,                    // the act's enemy HP multiplier. Set it with the calibration (balance.md)
    budget: [5, 0.7],         // threat in wave 1, and growth per wave
    pool: [{ enemy: 'grunt', weight: 3 }, { enemy: 'lantern', weight: 1, from: 4 }],
    intro: 'lantern',         // optional: the new enemy, named at the start
    boss: 'oni',              // optional: comes at the end of the last wave
    feats: ['noLeaks', 'maxUnits:3', 'withUnit:mina'],   // three, from content/feats.ts
},
```

These are the conventions the launch worlds follow, and the content test checks them:

- Six acts.
- Each act longer than the last: 10, 12, 14, 16, 18, 20 waves in World 1, more later.
- The last act ends in a boss.
- One new enemy per act.
- Feats that ask for an unusual team.
- At least one feat a starter team can earn.

Budgets are kept low, so HP (not crowds) carries the difficulty. Aim for a last wave of 10–30 threat.

## Then

1. Run the calibration and copy its `hp` numbers into the acts (see [balance.md](balance.md)).
2. Add a reference team for the world in `sim/teams.ts`: `REFERENCE`, plus the level a player is expected
   to have there in `EXPECTED_LEVEL`. The balance tests then cover the new acts.
3. If a Rare's awakening should send players here, set its `awaken.mat` to the new material.
