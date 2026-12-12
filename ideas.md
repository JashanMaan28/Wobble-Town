# Wobble RNG: drop ideas to model in Sculta

New cosmetics that only drop from Wobble RNG rolls, ready to model. They are never sold. Each roll has a tiny chance
of dropping one, and the server strips it from anyone who doesn't own it.

## How a drop gets into the game

1. **Model it** in `art/sculta/avatar/<cat>/` (`hat`, `face`, `neck`, `shoulder`, `back` or `pkg`). Name every part
   `<id>__<group>`, for example `rng_jackpot__glow`. The groups are `tint` (takes the player's colour), `glow`
   (emissive), and `metal`, `gloss` and `fixed` (keep their own material). The spaces and gotchas are in
   [`art/sculta/avatar/README.md`](art/sculta/avatar/README.md): **Z is up and the front looks down -Y**.
2. **Build** with `node art/sculta/avatar/build.mjs <cat>`. Check it with `/lineup.html?cat=<cat>&plus=1&view=three`
   while `npm run dev` runs.
3. **List it** in `src/shared/shop.ts` (the `D(...)` lines at the bottom: id, slot, tier, name) and give it odds in
   `src/shared/rng/drops.ts` (`DROPS`, "1 in n rolls", rarest first).

The seven drops already in the game (below) are drawn in code for now. Model one in Sculta under the same id and the
game uses your model instead. Nothing else changes.

**How rare is rare?** At the base roll speed, a player rolls about 1,600 times an hour.

| Odds | About how long |
|---|---|
| 1 in 250,000 | 150 hours of rolling |
| 1 in 2,500,000 | 1,500 hours of rolling |
| 1 in 50,000,000 | a lifetime |

Luck only helps drops a little (the square root of luck). Keep new drops between 1 in 200,000 and 1 in 100,000,000.

## Remodel the seven that exist (drawn in code today)

| id | Slot | Name | What it is now | Ideas for the Sculta version |
|---|---|---|---|---|
| `rng_pendant` | neck | Clover Pendant | gold ring chain, four green discs | heart-shaped leaves with a vein groove (`glow` veins), a tiny ladybug on one leaf |
| `rng_halo` | hat | Lucky Halo | gold torus, four sparks | a braided gold ring with little clover knots, glow underside |
| `rng_visor` | face | Odds Visor | teal-to-pink glass band | a sleek visor with a percent sign etched in each lens, side fins |
| `rng_wisp` | shoulder | Fortune Wisp | gold orb with a glow shell | a tiny spirit with a teardrop flame body and two dot eyes, a coin in its arms |
| `rng_wings` | back | Starlight Wings | fans of night-sky feathers | proper layered feathers, deep indigo with cyan tips (`glow` tips), small stars set into the feathers |
| `rng_crown` | hat | Crown of Odds | gold band, 5 points, gems, a die | points shaped like card suits (spade, heart, club, diamond, star), a big die in front |
| `rng_rift` | back | Rift Ring | purple ring with a swirl | a cracked stone ring with glowing runes; keep the swirl in code (it animates) |

The code moves some of these: the halo bobs, the wisp floats, the wings flap, the crown's die and the rift sway. A
Sculta model is static. Tell me which ones should keep moving and I'll animate the modelled parts by name.

## New drop ideas

Tiers on a drop are only a ribbon in the Locker (`rare`, `epic`, `legendary`). The odds are what make it rare.

### Hats (head space: the head is a 1.3 cube centred at (0, 0, 0.68), top at z = 1.33)

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_jackpot` | Jackpot Topper | legendary | 1 in 5,000,000 | a black top hat with a band of three slot reels showing 7 7 7 (`glow` sevens), a little lever on the right side. ~0.9 tall |
| `rng_cloverbeanie` | Four-Leaf Beanie | epic | 1 in 300,000 | a knit beanie (`tint`) with a big four-leaf clover pompom; leaf veins in `glow` green |
| `rng_dicehalo` | Dicey Halo | legendary | 1 in 3,000,000 | six tiny dice in a ring over the head (z about 1.8, radius 0.6), each a different pip face. Code can spin it |
| `rng_oddsmaker` | Oddsmaker's Hat | legendary | 1 in 8,000,000 | a tall bent wizard hat covered in % and ★ patches, a glowing die hanging off the tip |
| `rng_comet` | Comet Crest | epic | 1 in 700,000 | a helmet crest shaped like a comet: a bright head at the brow, the tail streaming back over the top (`glow` gradient) |

### Face items (head space; the face is at y = -0.65)

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_monocle` | Monocle of Fortune | epic | 1 in 350,000 | a gold monocle on the right eye with a clover-shaped lens (`gloss` green) and a thin chain to the ear |
| `rng_sevens` | Lucky Sevens | epic | 1 in 500,000 | chunky shades whose lenses are two glowing 7s |
| `rng_starmask` | Starlit Mask | legendary | 1 in 4,000,000 | a half mask (eyes and nose) in deep blue with constellation dots and lines in `glow` |

### Neck items (body space: the torso is 2 × 1 × 2, from z = 2 to 4; the chest faces -Y)

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_horseshoe` | Horseshoe Torc | epic | 1 in 250,000 | a gold neck ring with a horseshoe pendant hanging upright on the chest, little nail holes |
| `rng_raffle` | Raffle Scarf | rare | 1 in 200,000 | a scarf made of a long strip of red and yellow raffle tickets, numbers printed on them (`tint` for the paper) |
| `rng_coinchain` | Coin Chain | epic | 1 in 600,000 | a chain of small gold coins with a big Wobux coin as the medallion |

### Shoulder pets (body space; they sit on the left shoulder at (1.5, 0, 4))

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_fortunekitty` | Fortune Kitty | epic | 1 in 450,000 | a round little cat holding a coin, one paw raised. Code can wave the paw if it's its own part (`rng_fortunekitty__fixed2`) |
| `rng_pocketmoon` | Pocket Moon | legendary | 1 in 2,000,000 | a tiny crescent moon with a sleepy face and a nightcap, floating 0.5 over the shoulder (`glow` rim) |
| `rng_dicedrone` | Dice Drone | epic | 1 in 900,000 | a d20 with two tiny propellers and one camera eye |

### Back items (body space; the back is y = +0.5)

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_cardwings` | Card Wings | legendary | 1 in 6,000,000 | two fans of playing cards spread like wings, card edges in `glow` gold, a big ace in the middle of each |
| `rng_hourglass` | Hourglass Pack | legendary | 1 in 12,000,000 | a big brass hourglass on straps, glowing sand in the bottom bulb (`glow`) |
| `rng_auroracape` | Aurora Cape | legendary | 1 in 8,000,000 | a long cape with a green-to-violet aurora gradient (`glow`, vertex colours) and a star clasp at each shoulder |
| `rng_prizewheel` | Prize Wheel | legendary | 1 in 20,000,000 | a carnival prize wheel on the back with coloured wedges and a pointer at the top. Code spins it if the wheel is its own part |

### Whole characters (packages; each part replaces that piece of the body)

| id | Name | Tier | Odds | Look |
|---|---|---|---|---|
| `rng_golden` | Golden Wobbler | legendary | 1 in 100,000,000 | the whole blocky body cast in gold (`metal`) with glowing seams (`glow`), a gold version of your face |
| `rng_starchild` | Starchild | legendary | 1 in 250,000,000 | a body made of night sky: dark blue with star speckles, a glowing outline, a little comet orbiting the head (`hat` part) |

## Weather-only drops

These would only drop while the shrine has that weather, which makes the rare weathers worth waiting for. They need a
small code change: a `biome` field on a drop in `drops.ts`, checked in `rollDrop`. Ask me when you've modelled one.

| Weather | id | Name | Slot | Look |
|---|---|---|---|---|
| Snowfall | `rng_frostantlers` | Frost Antlers | hat | antlers made of ice crystals (`glow` pale blue) |
| Rain Shower | `rng_raincloud` | Rain Cloud Buddy | shoulder | a tiny rain cloud with a face, little drops hanging under it |
| Meteor Night | `rng_meteorshard` | Meteor Shard | neck | a jagged glowing rock pendant on a cord |
| Crimson | `rng_crimsonhorns` | Moonlit Horns | hat | small curled horns with a red crescent moon between them |
| The Big Wobble | `rng_glitchvisor` | Glitch Visor | face | a visor made of offset blocks in clashing colours, like a broken screen |

## Rules of thumb

- **Original only:** no names, shapes or logos from other games.
- **Small and readable:** one strong shape you can tell apart at 30 studs. Glow on the part that matters, not
  everywhere.
- **Triangles:** keep an accessory under about 3,000 and a package under about 8,000 (`decimate` after `remesh` or
  `deform`).
- **Cutting through the head:** hats sit on the head top (z = 1.33). A hat that covers the whole head goes in
  `HOOD_HATS` (`src/client/engine/avatar/items.ts`), and a tall one in `TALL_HATS` so the name tag clears it.
