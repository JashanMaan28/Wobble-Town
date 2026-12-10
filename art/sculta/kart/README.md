# Wobble Kart (Sculta)

The kart game's cars and track scenery, modelled in Sculta and served as static GLBs from `public/kart/`. The game loads
them in `src/client/games/kart/carModels.ts` (cars) and `src/client/games/kart/props.ts` (scenery). Until a file arrives
(or if it's missing) the game draws stand-ins, so a missing model never breaks a race.

```
node art/sculta/kart/build.mjs                   # build everything (only files edited since their last build)
node art/sculta/kart/build.mjs cars              # one category
node art/sculta/kart/build.mjs cars buggy pip    # rebuild just these
node art/sculta/kart/build.mjs -preview farm     # also render a quad preview PNG of each (into $WT_TMP/kart)
```

One file per model, `<cat>/<id>.sculta`; `build.mjs` joins each category into `public/kart/<cat>.glb`, keeping only
nodes whose names contain `__`. Name helpers and stand-ins with a leading `_` so they stay out of the export.

| category | what |
|---|---|
| `cars`   | one file per car in `src/client/games/kart/cars.ts` |
| `common` | props any track uses: cones, chevron signs, tyre stacks, barriers, flags, rocks |
| `farm` `woods` `city` `beach` `alpine` | each theme's own props (Hayfield, Pinewood, Downtown, Sunburn Shores, Summit) |

## Spaces (Z up, the front looks down -Y, 1 unit = 1 stud)

- **Cars:** centred on x = 0, wheels standing on z = 0, the middle of the wheelbase near y = 0, nose toward -Y. Length,
  wheel radii, seat and exhaust match the car's entry in `cars.ts` (cars.ts uses three.js car space: car (x, y, z) =
  Sculta (-x, z, y)). The driver is the player's avatar at 0.6 scale sitting on the seat point: leave the cockpit open
  (or under glass). Each file keeps a `_driver` stand-in to check that.
- **Props:** origin at the middle of the base, standing on z = 0. A prop that has a front (a sign, a shop, a lamp's
  arm) faces -Y: the game turns that side toward the road. Long pieces laid along the road (fences, barriers, rails)
  run along X, 6 studs long, centred.

## Naming

- `<id>__<part>`: every node of a model starts with its id. The game groups meshes by the part before `__`.
- Cars: `paint` takes the racer's colour; `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` are the wheels (a tyre centred
  on its axle) and `wheel_fl_hub`... go with them: the game turns each wheel round its middle and steers the front pair.
  Everything else (`trim`, `chrome`, `glass`, `light`, `tail`, `detail`...) keeps its own material.
- Materials named `glow` or with an emissive colour stay lit at night.
