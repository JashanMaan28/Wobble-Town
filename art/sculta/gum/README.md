# Wobble Gum, Worlds 2 and 3 (Sculta)

The islands of Worlds 2 and 3, their moving platforms, the portals, their pets and eggs, and the gems, modelled in Sculta
and served as static GLBs from `public/gum/`: `isles` and `pets` are World 2, `isles3` and `pets3` World 3 (its pets
and eggs, plus `gem` and `biggem`). The game loads them in `src/client/games/gum/models.ts`; until they arrive (or if one is missing)
it draws plain stand-ins, so a missing model never breaks the game.

```
node art/sculta/gum/build.mjs                    # build everything
node art/sculta/gum/build.mjs pets               # one category
node art/sculta/gum/build.mjs pets hermit otter  # rebuild just these (the rest are reused)
node art/sculta/gum/build.mjs -preview isles     # also render a preview PNG of each file
node art/sculta/gum/build.mjs -nomerge pets3 koi # build only, leaving public/gum alone (for several modellers at once)
```

Budgets: an island (with its platform) about 30k to 70k triangles, a pet 2k to 8k, an egg 2k to 5k.

`build.mjs` runs the Sculta CLI on every `<cat>/*.sculta`; `../avatar/merge.mjs` joins each category into
`public/gum/<cat>.glb`, keeping only nodes whose names contain `__` (stand-ins left in a scene for previews never ship).
Each merged file is then Draco-compressed by `draco.mjs` (about a fifth of the size; the game decodes it with the
decoder in `public/draco/`). `node art/sculta/gum/draco.mjs <file.glb>` compresses a file by hand, and `check_cols.mjs`
decodes before it reads.

## Naming

- `<id>__<part>`: the game groups meshes by the part before `__`, so every node of a model starts with its id.
- Pets: the pet's id from `src/client/games/gum/pets.ts` (`hermit`, `kraken`, `gumlord`...). Eggs: `egg_<egg id>`
  (`egg_shell`, `egg_blizzard`, `egg_lunar`, `egg_core`).
- Islands: the island's name in lower case without "the" (`coral_lagoon`, `gum_core`; see `isleId` in `isles.ts`).
  `<id>__col<n>` nodes are colliders: boxes the game makes solid, never drawn. Every part of an island that stands
  between a step (1.2) and a head (5.3) above the pad under it needs one (one box per node: the game takes each node's
  bounding box, so a thin turned thing like a standing gear or a hedge is a chain of small boxes). Flat decals, grass,
  flags and the like are left soft. After a rebuild, `node art/sculta/gum/check_cols.mjs` lists anything solid-looking
  left uncovered, and any collider in the way of the stands or the launch lane.
- Platforms: `plat_<island id>__*`, made at unit size (top flat at z = 0, filling the square +-1); the game scales them by
  the platform's half-width. `plat_rest` is the checkpoint cloud.
- The portals: `portal__*` (World 2's, on Gum Core) and `portal3__*` (World 3's, on World 2's last island), each with a
  `__swirl` part turning in its opening.
- Gems: `gem` (the small one, origin at its middle) and `biggem` (a cluster on a rock), in `pets3`.

## Spaces (Z up, the front looks down -Y)

- An island's pad point (u, v) (u along the way up to the next island, v across it) sits at Sculta (u, -v); the top of
  its lawn is z = 0. `isles/pads.json` and `isles3/pads.json` hold every island's pads (written from
  `src/client/games/gum/data.ts` by `node art/sculta/gum/pads.mjs`; never edit them by hand): the model's walkable tops
  must match them, because the game walks on the pads, not on the mesh. `wall: true` pads are solid raised blocks, top at
  `y`; `egg: true` puts an egg stand on the egg spot; `last: true` means no launch and no platform.
- Check World 3 islands with `node art/sculta/gum/check_cols.mjs -w3` (or `-w3 <file.glb>` for one built alone).
- Keep clear: radius 5 round each spot in `pads.json` (spawn, sign, stall, egg, launch) and the launch lane (u from 10 to
  the island's edge, |v| <= 6). The game puts its own stands there.
- Pets: origin at the middle of the body, lowest point near z = -1, about 2 to 2.6 studs across. Eggs: 3.4 wide by 4.4
  tall, centred on the origin.
- `mirror(x)` keeps the original and adds its reflection: `a | mirror(x)` is both sides, and `a | add(a | mirror(x))`
  makes a double.
