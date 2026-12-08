# Wobble Defense unit models (Blender)

Each modelled unit is built from code: a folder here, built by `run.py` into `public/defense/units/<id>.glb`. What
the game reads from the file (node names, clips, level parts) is in
`src/client/games/defense/docs/adding-a-unit.md`, under "What the game reads from a model file".

| File | What it is |
|---|---|
| `run.py` | builds a unit: `-- <folder> -export` (the game file) or `-- <folder> -preview` (renders) |
| `lib.py` | scenes, collections, flat/painted materials, rounded boxes, spheres, cylinders |
| `r6.py` | the R6 body (`body`), posing (`aim_arm`), held props (`hand_prop`), `body_parts` |
| `gunner.py` | a long gun in both hands: `hold_low_ready`, `two_hand_aim`, `muzzle_flash`, `shot` |
| `rig.py` | `rig_actor`, `merge`, `marker`, `level_name`, clips (`clip`, `poses`, `plus`, `hide_at_rest`), `export_scene`, `export_glb` |
| `stage.py` | lights, camera and renders for previews |
| `harry_aj/`, `ajit/` | the units: their look (`chars.py`...), `build.py` (`preview()`), `export.py` (`OUT`, `export_unit(path)`, clips) |

## Running it

Headless, with any Blender 4.2+ (Windows path shown):

```bash
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$B" -b --factory-startup --python art/blender/units/run.py -- ajit -export     # -> public/defense/units/ajit.glb
"$B" -b --factory-startup --python art/blender/units/run.py -- ajit -preview    # renders -> $WT_TMP
```

In a running Blender (Blender MCP), from the repo root:

```python
import os, sys
os.chdir(r'<repo>')
os.environ.setdefault('WT_TMP', r'<a folder for preview renders>')
sys.argv = ['blender', '--', 'ajit', '-export']
exec(open('art/blender/units/run.py', encoding='utf-8').read(), {'__name__': '__main__'})
```

A run cleans up after itself. It removes every scene, object, mesh, material, action and collection it created, so
the open file is left as it was. `-keep` skips that cleanup entirely, leaving everything the run made (the preview
or `<unit>_Export` scene among it) to inspect. Nothing that was in the file is deleted. While an export runs, every
object in the file whose name starts with a lowercase letter (the form the export's node names take) is renamed
aside and given its name back afterwards; with `-keep`, one whose name the kept export now uses ends up `.001`.

`export_glb` refuses to write a file with a node name Blender suffixed (`.001`) or a level part not in the
`_lv<a>to<b>` form, since the game would show those parts at the wrong levels. Even so, **don't save someone's file after building into it** unless
they ask. The safest place to try a change to `rig.py` or `run.py` is headless, and that's where to test changes to
those two files.

## One namespace

`run.py` reads the shared modules and then the unit's files into one namespace, fresh on every run, so an open
Blender always runs the latest code. A unit file that redefines a shared name gets a warning, because every file
then sees the new value. Prefix a unit's own names (`AJIT_…`, `PREVIEW_…`). `S`, `OUT`, `BUDGET` and `OUTDIR` are
meant to be set per unit.

## Looks that change with level

Name a part `level_name(base, a, b)`, which gives `<base>_lv<a>to<b>`: shown at levels a..b, where 0 is placed, 6
the top upgrade and 7 awakened. A part shows only in its own range, except that an awakened unit (level 7) with no
part of a name for 7 keeps the one that covers 6. Ajit's outfit (`ajit/chars.py` makes
the variants, `ajit/export.py` rigs each as its own node under the body part that carries it) and Harry's trees
(`TREE_LEVELS` in `harry_aj/export.py`) are the two examples.
