# Harry & AJ (Wobble Defense's stash farm unit): the preview scene and the game model.
#
#   B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
#   "$B" -b --factory-startup --python art/blender/units/harry_aj/run.py -- -export    # -> public/defense/units/harry.glb
#   "$B" -b --factory-startup --python art/blender/units/harry_aj/run.py -- -preview   # renders of all 6 tiers -> $WT_TMP
#
# With Blender open (e.g. through Blender MCP) the same flags work from the Python console:
#   import sys; sys.argv = ['blender', '--', '-preview']; exec(open('art/blender/units/harry_aj/run.py').read())
# -preview leaves the "HarryAJ" scene (one collection per tier) in the open file; -export builds into a
# separate "HarryAJ_Export" scene. Neither touches any other scene.
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'art', 'blender', 'units', 'harry_aj')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(HERE))))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def load(export):
    ns = {'__name__': 'harry_aj'}
    for f in ('lib.py', 'chars.py', 'trees.py', 'stage.py', 'build.py', '../rig.py', 'export.py'):
        with open(os.path.normpath(os.path.join(HERE, f)), encoding='utf-8') as fh:
            exec(compile(fh.read(), f, 'exec'), ns)
        if f == 'lib.py':
            ns['EXPORT'] = export
    return ns


if '-export' in ARGS:
    g = load(True)
    out = os.path.join(ROOT, 'public', 'defense', 'units', 'harry.glb')
    print('harry_aj export:', g['export_unit'](out), '->', out)
if '-preview' in ARGS or not ARGS:
    g = load(False)
    cam = g['setup_stage']()
    g['build_all']()
    sp = g['SPACING']
    g['aim'](cam, (5 * sp / 2, 0, 4), 150, yaw=-10, pitch=9)
    g['render']('lineup.png', (2400, 750))
    for t in range(1, 7):
        g['aim'](cam, ((t - 1) * sp, 0.6, {1: 3.2, 2: 3.4, 3: 3.8, 4: 4.6, 5: 4.9, 6: 5.3}[t]), {1: 24, 2: 25, 3: 27, 4: 32, 5: 34, 6: 37}[t], yaw=-24, pitch=8)
        g['render'](f'lv{t}.png', (700, 850))
    print('harry_aj preview ->', g['OUTDIR'])
