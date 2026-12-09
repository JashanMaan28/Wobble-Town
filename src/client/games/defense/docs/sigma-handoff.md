# Mr. Sigma: what is done, what is left (model and animation)

**Done (placeholder look).** `content/units/sigma.ts`, the `curve` attack shape (`core/curve.ts`, hit test in
`core/targeting.ts`, rating in `sim/power.ts`, chalk-graph drawing in `match.ts` `graphFx`), a box-built `chalk` weapon in
`view/models.ts`, tests in `core/curve.test.ts`. He is balanced by the normal power test (Epic).

**The unit.** Epic, magic, ground, cap 3. One level per function, each with more range:

| Level | Function | Range | Note |
|---|---|---|---|
| 0 | linear `y = mx` | 10 | straight chalk line |
| 1 | quadratic `y = x²` | 12 | bolt curves |
| 2 | cubic `y = x³ − x` | 14 | S-bend |
| 3 | quartic `y = x⁴ − x` | 16 | double bend; Hybrid (hits flyers) |
| 4 | sine | 18 | a wave across the road |
| 5 | `x sin x` | 20 | the wave grows |
| 6 | chirp `sin x²` | 23 | sweeping spiral |

**Left for the model and animation pass** (see `adding-a-unit.md`, "A new modelled unit"):

1. `art/blender/units/sigma/` with `export.py` (`OUT = 'sigma.glb'`), built on `r6.py` `body()`; then set `look.model: 'sigma.glb'`.
2. Clips the match already plays: `idle`, `place`, `upgrade`, `attack` (every shot). Ideas: `attack` = he flicks the chalk and
   writes the function in the air; `upgrade` = he turns to a blackboard and writes the next formula (the card shows
   `CURVES[fn].formula` for each level, ready to use as the board text).
3. A look that changes per level, one variant per range (`sigma_<piece>_lv<a>to<b>`): e.g. the formula on his board, a
   longer pointer, more chalk dust, glasses to a lab coat.
4. The graph itself is drawn by `graphFx` as thin white tracers, 16 per shot. A nicer version (chalk-dust trail, the formula
   fading in at the end) belongs in the view, not the rules: `curveWorld()` already gives the exact points.
5. Optional: sounds (a chalk scratch per shot) in `onEvents`, the `hit` case.
