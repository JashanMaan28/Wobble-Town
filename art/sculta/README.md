# Town models (Sculta)

The town's modelled props are written in Sculta-Pipe, a small modelling language (Z-up, metres = studs). Each
`.sculta` file here is one GLB in `public/town/`: run it in Sculta, then export the whole scene (`scene: true`) to
that path.

| source            | exports to                 | nodes                                                                   |
|-------------------|----------------------------|-------------------------------------------------------------------------|
| `nature.sculta`   | `public/town/nature.glb`   | canopy, trunk, branches, pine, ptrunk, bush, rock, mountain             |
| `street.sculta`   | `public/town/street.glb`   | lamp_iron, lamp_cap, lamp_frame, lamp_glow, lamp_gold, bench_wood, bench_iron |
| `fountain.sculta` | `public/town/fountain.glb` | the plaza fountain                                                      |
| `spawn.sculta`    | `public/town/spawn.glb`    | the spawn pad                                                           |

`src/client/town/models.ts` loads them and gives each material name its look (`townMaterial`), so the colours in
these files only matter in Sculta's own previews. Foliage, rocks and the far islands bake light-on-top, shade-underneath
vertex colours (`vcolor`), which the town multiplies by a colour per tree or rock. Keep node and material names as
they are: the town looks them up by name.

Everything is served as static files from `public/`, so Cloudflare serves them free, like the rest of the client.
