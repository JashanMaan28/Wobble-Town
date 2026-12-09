# Mr. Sigma: the model and animation pass (done)

**Rules.** `content/units/sigma.ts`, the `curve` attack shape (`core/curve.ts`, hit test in `core/targeting.ts`, rating
in `sim/power.ts`), tests in `core/curve.test.ts`. He is balanced by the normal power test (Epic).

| Level | Function | Range | Beard | Polo | Board |
|---|---|---|---|---|---|
| 0 | linear `y = mx` | 10 | none | light blue | `y = mx` |
| 1 | quadratic `y = x²` | 12 | stubble | light blue | `y = x²` |
| 2 | cubic `y = x³ − x` | 14 | short, moustache | red | `y = x³ − x` |
| 3 | quartic `y = x⁴ − x` (Hybrid) | 16 | short beard | red | `y = x⁴ − x` |
| 4 | sine | 18 | beard | black | `y = sin x` |
| 5 | `x sin x` | 20 | full, greying | black | `y = x sin x` |
| 6 | chirp `sin x²` | 23 | big grey beard | Boise State blue and orange, matching sneakers | `y = sin x²` |

His pointer is longer at levels 3-4 and again at 5-6 (its chalk tip glows at the top).

**Model.** `art/blender/units/sigma/` (`chars.py` his look and the board, `export.py` the rig and clips, `build.py`
the preview lineup) exports `public/defense/units/sigma.glb`: the actor `sigma` with `sigma_<piece>_lv<a>to<b>`
variants (beard, polo, shoes, pointer, chalk dust), and `sigma_board`, a still node beside him with one
formula-and-graph child per level. He turns to aim; the board stays put.

**Clips.** `idle` (taps his pointer, looks over the class), `place` (drops in), `upgrade` (a jump, a spin and a
touchdown with both arms up), `attack` (pointer back over his shoulder, flicked at the target with a scribble and a
puff of chalk dust off the tip).

**Shot and sound.** `view/chalk.ts` draws each shot as chalk dust running out along `curveWorld()` (the same points
the rules hit), then writes the formula where the graph ends and fades it out. `match.ts` plays a chalk scratch (two
high noise bursts) for curve shots in place of the usual hit beep.

**Exporting without the Blender app.** The `bpy` wheel from PyPI (5.3, Python 3.13) runs `run.py` headless, but it
ships without Blender's Draco bridge, so its GLB comes out uncompressed. Compress it afterwards with the same
quantization `rig.py` asks for:
`npx @gltf-transform/cli draco raw.glb public/defense/units/sigma.glb --method edgebreaker --quantize-position 13 --quantize-normal 9`.
Node extras (`rest`, `rest_scale`) and the clips come through unchanged.
