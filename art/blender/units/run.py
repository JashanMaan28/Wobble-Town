# Builds a unit model in Blender: its preview scene, or its game file. Every unit has a folder here; run.py loads
# the shared modules (lib.py, rig.py, r6.py, gunner.py, hero.py, stage.py), then the unit's own .py files (alphabetically, then
# build.py, then export.py) into one namespace.
#
#   B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
#   "$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -export    # -> public/defense/units/<OUT>
#   "$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -preview   # preview renders -> $WT_TMP
#
# With Blender open (e.g. through Blender MCP) the same arguments work from the Python console:
#   import sys; sys.argv = ['blender', '--', 'harry_aj', '-preview']; exec(open('art/blender/units/run.py').read())
#
# A unit's export.py defines OUT (its file name) and export_unit(path) -> stats; build.py, if any, defines
# preview() (build the preview scene and render it). -preview leaves the "<unit>" scene in the open file;
# -export builds into a separate "<unit>_Export" scene. Neither touches any other scene.
#
# Enemies live in ../enemies/<folder>/ and are named "enemies/<folder>" (or "enemies/all" for every one). They load
# ../enemies/foe.py after the shared modules and export to public/defense/enemies/; an enemy folder's export.py may
# define OUTS ({file: export function}) instead of OUT / export_unit, for several enemies built alike (the imps).
#   "$B" -b --factory-startup --python art/blender/units/run.py -- enemies/grunt -export
#   "$B" -b --factory-startup --python art/blender/units/run.py -- enemies/all -export
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'art', 'blender', 'units')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
UNIT = next((a for a in ARGS if not a.startswith('-')), None)
SHARED = ('lib.py', 'rig.py', 'r6.py', 'gunner.py', 'hero.py', 'stage.py')
FOES = os.path.join(os.path.dirname(HERE), 'enemies')


def is_foe(unit):
    return unit.startswith('enemies/')


def load(unit, export):
    foe = is_foe(unit)
    name = unit.split('/', 1)[1] if foe else unit
    ns = {'__name__': name, 'UNIT': f'foe_{name}' if foe else unit, 'EXPORT': export}
    folder = os.path.join(FOES, name) if foe else os.path.join(HERE, unit)
    own = sorted(f for f in os.listdir(folder) if f.endswith('.py') and f not in ('build.py', 'export.py'))
    shared = [os.path.join(HERE, f) for f in SHARED] + ([os.path.join(FOES, 'foe.py')] if foe else [])
    files = shared + [os.path.join(folder, f) for f in own + ['build.py', 'export.py']]
    for path in files:
        if os.path.exists(path):
            with open(path, encoding='utf-8') as fh:
                exec(compile(fh.read(), path, 'exec'), ns)
    return ns


def run(unit):
    if '-export' in ARGS:
        g = load(unit, True)
        where = os.path.join(ROOT, 'public', 'defense', 'enemies' if is_foe(unit) else 'units')
        outs = g.get('OUTS') or {g['OUT']: g['export_unit']}
        for f, fn in outs.items():
            out = os.path.join(where, f)
            print(f'{unit} export:', fn(out), '->', out)
    if '-preview' in ARGS or len(ARGS) == 1:
        g = load(unit, False)
        if 'preview' in g:
            g['preview']()
            print(f'{unit} preview ->', g['OUTDIR'])
        else:
            print(f'{unit} has no build.py, so no preview')


if not UNIT:
    print('run.py: name a unit folder, e.g. -- harry_aj -export')
elif UNIT == 'enemies/all':
    for d in sorted(os.listdir(FOES)):
        if os.path.isdir(os.path.join(FOES, d)) and not d.startswith(('_', '.')):
            run('enemies/' + d)
else:
    run(UNIT)
