# Town models (Sculta)

The town's modelled props are written in Sculta-Pipe, a small modelling language (Z-up, metres = studs). Each
`.sculta` file here is one GLB in `public/town/`: run it in Sculta, then export the whole scene (`scene: true`) to
that path.

| source            | exports to                 | nodes                                                                   |
|-------------------|----------------------------|-------------------------------------------------------------------------|
| `nature.sculta`   | `public/town/nature.glb`   | canopy, trunk, branches, pine, ptrunk, bush, rock, mountain             |
| `street.sculta`   | `public/town/street.glb`   | lamp_iron, lamp_cap, lamp_frame, lamp_glow, lamp_gold, bench_wood, bench_iron |
| `fountain.sculta` | `public/town/fountain.glb` | the plaza fountain: the Breaching Whale (all nodes merge by material)       |
| `festival.sculta` | `public/town/festival.glb` | garland posts, pennants, festoon bulbs, barrel planters, banners and hedges |
| `spawn.sculta`    | `public/town/spawn.glb`    | the spawn pad                                                           |

`src/client/town/models.ts` loads them and gives each material name its look (`townMaterial`), so the colours in
these files only matter in Sculta's own previews. Foliage, rocks and the far islands bake light-on-top, shade-underneath
vertex colours (`vcolor`), which the town multiplies by a colour per tree or rock. Keep node and material names as
they are: the town looks them up by name.

Everything is served as static files from `public/`, so Cloudflare serves them free, like the rest of the client.

To rebuild one, use the local Sculta build (the one the MCP server runs), e.g.
`~/src/sculta/target/release/sculta.exe eval --strict --scene --out public/town/fountain.glb art/sculta/fountain.sculta`.
Its list comprehensions only take `range(...)` (no literal lists, no nesting) and lists can't be joined with `+`: use
`range(-1,2,2)` for the two sides and `a | add([...])` to join pieces.

The fountain's size is fixed by `src/client/town/build.ts`, which hangs its falling-water curtains from the two bowl
lips, starts the jet on the axis at z 12.3, puts colliders over the basin (to 2.1) and the stem (r 1.6, to 12) and
runs the water channel out east from the step; the header of `fountain.sculta` lists the numbers to keep. Its glazes
(`cream`, `inkteal`, `tangerine`, `seafoam`, `ink`) are shared by other town pieces, so keep those names too.
