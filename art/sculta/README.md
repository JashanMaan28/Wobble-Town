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
| `footrace.sculta` | `public/town/footrace.glb` | the Festival Dash start/finish arch (all nodes merge by material)       |
| `shrine.sculta` | `public/town/shrine.glb` | Lucky Shrine: gate facing local -Y, lotus pedestal at the origin; the animated crystal and sign are drawn by `town/rng/shrine.ts` |
| `storefronts.sculta` | `public/town/storefronts.glb` | the shop row's false fronts: shared trim (`row_*`), the upper-window kit (`win_*`), each shop's crown, awning, bulbs and roof sign (`<kind>_*`) |
| `jobtools.sculta` | `public/town/jobtools.glb` | the jobs' tools held on a shift: `broom_*`, `can_*`, `parcel_*`, each with the hand's grip at its origin and its front at -y; `src/client/engine/avatar/tool.ts` poses them |
| `premium.sculta` | `public/town/premium.glb` | Wobble Premium: the daily present (`present_*`, lid and bow apart so they pop), its plinth, the velvet sofa (faces -Y) and the portal arch, each at its own origin |

`src/client/town/models.ts` loads them (except `footrace.glb`, which `src/client/town/trial/model.ts` loads on its own and
gives its own looks) and gives each material name its look (`townMaterial`), so the colours in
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

The storefronts are modelled in a shop's own frame (x across the 30-wide slot, y = 0 on the front wall with -y out over
the promenade, z up), and `src/client/town/storefronts.ts` places one set per shop and merges them by glaze. They dress
the builder's boxes without colliding, so they must keep clear of the doors, the name boards and the arcade's gamepad
colliders; the header of `storefronts.sculta` lists those numbers. Node names matter here: `row_*` goes on every shop,
`win_*` round every upper window, `<kind>_*` on that shop only (`<kind>_sign_*` is also hung small from the blade
bracket). `paint` and `neon` are tinted per shop by the town. Two things that tripped it up: `mirror(x)` keeps the
original and adds its reflection (it makes a symmetric pair, it doesn't flip), and nested comprehensions do work there
(`union([union([... for k in range(5)]) for i in range(-1,2,2)])`).
