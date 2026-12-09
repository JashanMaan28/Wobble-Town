# Avatar shop items (Sculta)

The Wobux shop's accessories and packages, modelled in Sculta and served as static GLBs from `public/avatar/plus/`.
The price list is `src/shared/shop.ts`; the game loads these in `src/client/engine/avatar/models.ts`.

```
node art/sculta/avatar/build.mjs                 # build every category
node art/sculta/avatar/build.mjs hat back        # some categories
node art/sculta/avatar/build.mjs -preview hat    # also render a PNG of each file
```

`build.mjs` runs the Sculta CLI on every `<cat>/*.sculta` and `merge.mjs` joins the results into `public/avatar/plus/<cat>.glb`,
keeping only nodes whose names contain `__`. Check them in the game's renderer at `/lineup.html?cat=<cat>&plus=1&view=three`
(views: front, three, back, side, top) while `npm run dev` runs.

## Naming

- Accessories: `<id>__<group>[n]`, e.g. `dreadcowl__glow`. The trailing number only keeps names unique.
- Packages: `<id>__<part>__<group>[n]`, where part is `head`, `torso`, `arml`, `armr`, `legl`, `legr` (each replaces
  that piece of the blocky body) or `hat` (worn over the player's own head, so their face still shows).
- Groups: `tint` takes the player's colour for that slot, `glow` is emissive, `metal`, `gloss` and `fixed` keep their
  own material.
- A part with no `__` (the `ref` stand-in body in each file) is left out of the game.

## Spaces (Z up, the front looks down -Y)

- `hat`, `face`: head space. The head is a 1.3 rounded cube centred at (0, 0, 0.68); its front is y = -0.65.
- `neck`, `shoulder`, `back`, `pkg`: body space. The torso is 2 x 1 x 2 from z = 2 to 4; shoulder pets sit on the left
  shoulder at (1.5, 0, 4); arms hang from z = 4 at x = +-1.5 (`arml` is +x); legs from z = 2 at x = +-0.5.

## Gotchas

- `mat("name")` with no colour does not reuse an earlier material of that name: repeat the whole `mat(...)`.
- `cone`, `cyl` and `pipe` are centred on their height: use `| align_z0(z)` to stand them on z.
- `remesh`, `deform` and twists multiply triangles: follow them with `decimate(ratio)`.
- A new hat that covers the whole head goes in `HOOD_HATS` (items.ts) so the hair hides under it.
