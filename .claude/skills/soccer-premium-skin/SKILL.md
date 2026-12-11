---
name: soccer-premium-skin
description: Design and add a premium Wobble Soccer skin sold for Wobux (like the Kraken), from concept to picker art, rig, tests and an in-game check. Use when asked to make, add or design a premium / Wobux / paid skin for Wobble (Wobbly) Soccer, or a soccer skin based on a character.
---

# Making a premium Wobble Soccer skin

A premium skin is a soccer skin you buy with Wobux in the lobby. It has to look clearly fancier than the 138 free
skins, some of which are already "Legendary". The Kraken (`soccer_kraken`: tentacles with physics, water
splashes) and Mr. Sigma (`soccer_sigma`: a held prop, jumps graphed in chalk) are the references: read them before
you start.

| Part | Where |
|---|---|
| Picture (body, head, anything on the blob) | `src/client/games/soccer/cosmetics/registry.js`, pack `skin-premium` |
| Live rig (limbs with physics, trails, effects on jump and land) | `src/client/games/soccer/premium/<name>.ts`, listed in `RIGS` in `premium/index.ts` |
| Price and tier | `src/shared/shop.ts`, slot `soccerskin` |
| Picker list | `src/client/games/soccer/cosmetics/names.ts` |
| Picker art | `public/art/soccer/skins/<id>.webp`, drawn by `scripts/soccer-skin-art.mjs` |

Everything else already works for any skin added this way: the lock and price badge in the lobby, the buy bar, the
server swapping an unowned skin for Classic (`stripPick` in `world.ts`), and its place right after Classic.

## 1. Settle the concept (with the user)

If the user hasn't fixed the details, ask about them in one AskUserQuestion: the concept and its signature details,
the tier and price, and anything else that isn't obvious. The Kraken is Epic at 5,000 Wobux. Use the same ladder for
the others: Rare 2,500, Epic 5,000, Legendary 10,000. Mr. Sigma (Legendary, 100,000) is a one-off showpiece price. When a skin is based on something in the repo (a tower
defense unit, a town character), read its source and docs first, and build the design from its real details.

A premium skin should have:
- **one signature silhouette feature** that reaches past the blob (the Kraken's mantle and arms)
- **motion**: something animated (`anim: true`) and, ideally, a rig
- **a reaction to play**: an effect on `jump` and `land` (`splash`) that fits the theme

## 2. Ids and rules

- The id is `soccer_<name>` (lowercase snake case, at most 32 characters). The skin, the shop item, `names.ts`, the
  picture file and the `RIGS` key all use the same id.
- The name fits the picker: 18 characters at most.
- **Visual only.** Never touch the sim, physics or hitbox. Rigs run on each client from what that client draws.
  They must not affect gameplay, and they need no networking.

## 3. The picture (registry.js)

Add an item to the `skin-premium` pack, above the `COS_LEGACY` block. The fields it can use:

- `fill`: a colour or `(g, c) => style`. `u.radial` and `u.linear` give gradients.
- `draw(g, c)`: drawn **inside** the body, clipped to it.
- `extras(g, c)`: drawn **outside** the body, after it (heads, ears, held things).
- `anim: true` if anything uses `c.t`. The registry reports an error if you leave it out.
- `rarity` matches the shop tier, and `tags` should include `'premium'`. Add a `desc` too.

The drawing rules:
- **Size everything by `c.r`**, never in fixed pixels. The picker art is drawn at r = 60 and the game at r = 32. The
  Kraken's eye ring first went missing from its picture because it was sized in pixels.
- The body is a capsule: its dome top is at y = -1.3r, its sides are at ±r, and its bottom is at y = +1.7r. The
  bottom sinks into the grass in play.
- The game draws one eye itself, at (0.4r × `c.look`, -0.4r) with radius 0.25r. Frame it; don't cover it.
- `c.look` is 1 facing right, -1 facing left. Mirror anything that has a front.
- **Hats.** `c.hat && !c.hat.clearTop` means a hat is worn. Shrink anything on top of the head then (the Kraken's
  mantle becomes a low cap).
- Leave canvas state as you found it (`g.save()` / `g.restore()` around clips and transforms).

### A photo face (a real person)

Mr. Sigma's head is a photo of the real teacher. **Only use a real person's likeness when the user confirms that
person has agreed.** Ask if they haven't said so, and note the permission in a comment on the item. Never use a
school's or team's logo or wordmark: use its colours instead (Mr. Sigma's royal blue and orange polo has no logo).

- Cut the head out of the photo in Python (PIL): trace a polygon round the head and beard, supersample it, feather it
  (Gaussian blur, about 2 px), then remove leftover wall-coloured pixels near the edge. Look at the cutout on a flat
  colour and fix any fringe. Save it as a webp with alpha in `public/art/soccer/premium/<name>-face.webp`
  (around 300 × 420 px, quality 90).
- In `extras`, get the picture with `u.image('/art/...')`. It returns null until the image has loaded, so draw a plain
  fallback head meanwhile. The item needs `anim: true`, because a cached sprite would freeze the fallback.
- Set `eyes: false` so the game doesn't draw its cartoon eye over the photo. The picker art is then cut below the chin.
- Size the head about 1.6r wide with its top at about -1.42r. The body below is the clothing; put the collar in
  `draw` so the beard overlaps it.

## 4. The rig (premium/<name>.ts), optional but expected

It implements `Rig` from `premium/index.ts`:
- `behind(g, p, t, sx, sy)`: world space, drawn before the blob. `sx`, `sy` are the blob's squash this frame.
  Keep per-player state in a `WeakMap<Actor, State>`. Step it at a fixed 60 Hz from `t` (at most 4 steps per
  frame). Start it again if `t` goes backwards or jumps past a second, or if the blob moves more than 140 px between
  frames (a kick-off).
- `splash(kind, p, power, emit)`: `'jump'` (power is the charge, 0 to 1) or `'land'` (power is the impact speed).
  Ignore landings with power below 2. `emit(x, y, n, opts)` makes particles. A charge above 0.95 is a full-power
  jump: give it something special.
- Blobs drop a few pixels at kick-off, and the `jump` splash can arrive a frame before or after the blob leaves the
  ground. A rig that reacts to being airborne must check that the blob really rose (Mr. Sigma's needs an 18 px
  rise), or the kick-off counts as a jump.
- `headroom`: how far (× r) to lift the charge ring and name tag when nothing on the head is taller than the blob.
- The floor that blobs rest on is `GROUND + 0.7 * p.radius - 2`.
- The player's facing is `p.playerNum === 1 ? 1 : -1`.
- Then register it in `RIGS` in `premium/index.ts`.

## 5. Shop, list and picture

1. `src/shared/shop.ts`: add `['soccer_<name>', '<Name>', price]` to the `soccerskin` `T(...)` line for its tier
   (add a line for a new tier).
2. `cosmetics/names.ts`: add `["soccer_<name>","<Name>",rarity]` to the **end** of the `skin` list, in pack order
   (rarity: 0 common, 1 rare, 2 epic, 3 legendary).
3. Picture: `CHROME=/opt/pw-browsers/chromium node scripts/soccer-skin-art.mjs soccer_<name>`. Drop `CHROME=` where
   Playwright has its own browser. **Name the id**: without one, the script redraws all 139 pictures.
4. `e2e/soccer.spec.ts`: the lobby test counts the skins (`toEqual([N, 137, 56, 76])`). Add one.
5. The skin count in the comment at the top of `games/soccer/def.ts`.

## 6. Look at it, and keep changing it until it looks good

- **A quick preview sheet** (no server): idle, charging, rising, apex, falling, landed, and with a hat:
  `node .claude/skills/soccer-premium-skin/preview.mjs soccer_<name> /tmp/sheet.png [hat]`
  Then read the PNG and fix what looks off. Also check the picture's webp, upscaled on a light background.
- **In a real match**: start the dev server (`WT_STATE=.wrangler/e2e-5299 WT_E2E=1 npx vite --port 5299 --strictPort`,
  in the background), then run `node .claude/skills/soccer-premium-skin/ingame.mjs soccer_<name> /tmp/shots`. It
  plays a solo match wearing the skin, jumps, saves `g1..g4.png`, and prints any page errors. Stop the server
  afterwards.

## 7. Tests and checks

- Add `src/client/games/soccer/premium/<name>.test.ts` (copy `kraken.test.ts`). It checks that the rig belongs to
  this skin only, that every drawn point is finite and stays near the blob and above the floor through a jump, that
  it starts again after a teleport, what `splash` does, and `skinLift`.
- Add the item to the premium-skin test in `src/shared/shop.test.ts` (its id, slot, price and tier).
- Run `npx tsc -p tsconfig.client.json --noEmit`, `npx tsc -p tsconfig.server.json --noEmit`, and
  `npx vitest run --project unit`. `art.test.ts` fails if the picture is missing.
- Commit the picture together with the code.
