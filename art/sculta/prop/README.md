# Prop Hunt props (Sculta)

The props players hide as on the newer Prop Hunt maps, modelled in Sculta and served as static GLBs from
`public/prop/`, one file per category. The game loads a category only when a map that uses it is played
(`src/client/games/prop/models.ts`); until it arrives (or if it is missing) it draws plain stand-ins, so a missing
model never breaks the game.

```
node art/sculta/prop/build.mjs                       # build everything
node art/sculta/prop/build.mjs kitchen               # one category
node art/sculta/prop/build.mjs kitchen fridge stove  # rebuild just these (the rest are reused)
node art/sculta/prop/build.mjs -preview kitchen      # also render a quad preview PNG of each (into $WT_TMP/prop)
```

`build.mjs` runs the Sculta CLI on every `<cat>/*.sculta`, joins each category into `public/prop/<cat>.glb` with
`../avatar/merge.mjs`, and prints each file's size and triangle counts. It fails if a model is over 600 triangles.

## Rules

- One file per prop, `<cat>/<id>.sculta`, where `<id>` and `<cat>` are the prop's in
  `src/client/games/prop/catalog.ts`. Every node is `<id>__<part>` with one material.
- Z up, the front looks down -Y, standing on z = 0, centred on x and y.
- Make it the size written in `catalog.ts` (x = width, z = height, y = depth). The game stretches the model to exactly
  that size, because the size is the prop's collision box and its health; the test in
  `src/client/games/prop/maps.test.ts` fails if a model is more than 20% off.
- Under 600 triangles: few segments on round things (8 to 12), and keep parts that overlap in separate nodes
  (shapes joined with `add` that cross each other are unioned, which adds triangles).
- Colours only, no textures: the game bakes each part's colour into the mesh so every prop shares one material.
  Glass is drawn opaque, so put anything meant to be seen through it in front of it.
