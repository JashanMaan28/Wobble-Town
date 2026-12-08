# Builds a unit model in Blender: its preview scene, or its game file. Every unit has a folder here; run.py loads
# the shared modules (lib.py, rig.py, r6.py, gunner.py, stage.py), then the unit's own .py files (alphabetically, then
# build.py, then export.py) into one namespace. The files are read fresh on every run, so an open Blender (Blender
# MCP) always runs the latest code without reloading anything.
#
#   B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
#   "$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -export    # -> public/defense/units/<OUT>
#   "$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -preview   # preview renders -> $WT_TMP
#
# With Blender open (e.g. through Blender MCP) the same arguments work from the Python console:
#   import sys, os; os.chdir('<repo>'); sys.argv = ['blender', '--', 'harry_aj', '-export']
#   exec(open('art/blender/units/run.py').read())
#
# Cleaning up: everything a run creates (scenes, collections, objects, meshes, materials, actions, curves, images) is
# removed again when it is done, so the open file is left as it was. -keep skips that cleanup entirely (to look at
# the "<unit>" preview or "<unit>_Export" scene). Nothing that existed before the run is deleted; see export_scene
# in rig.py for the objects it renames aside while it runs.
#
# A unit's export.py defines OUT (its file name) and export_unit(path) -> stats; build.py, if any, defines
# preview() (build the preview scene and render it).
#
# Shared names: a unit file that redefines a name a shared module defines (S, M, body, eyes...) is warned about,
# since the later definition wins for every file. Prefix a unit's own names (AJIT_..., PREVIEW_...).
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'art', 'blender', 'units')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
UNIT = next((a for a in ARGS if not a.startswith('-')), None)
SHARED = ('lib.py', 'rig.py', 'r6.py', 'gunner.py', 'stage.py')
# shared names a unit may set on purpose
OVERRIDABLE = {'S', 'OUT', 'BUDGET', 'OUTDIR', 'preview', 'export_unit'}
TRACKED = ('scenes', 'collections', 'objects', 'meshes', 'materials', 'actions', 'curves', 'images', 'node_groups', 'cameras', 'lights', 'worlds', 'fonts')


def load(unit, export):
    ns = {'__name__': unit, 'UNIT': unit, 'EXPORT': export, 'KEEP': '-keep' in ARGS}
    folder = os.path.join(HERE, unit)
    own = sorted(f for f in os.listdir(folder) if f.endswith('.py') and f not in ('build.py', 'export.py'))
    shared = {}
    for f in SHARED:
        path = os.path.join(HERE, f)
        before = set(ns)
        with open(path, encoding='utf-8') as fh:
            exec(compile(fh.read(), path, 'exec'), ns)
        for k in set(ns) - before:
            shared.setdefault(k, f)
    for f in own + ['build.py', 'export.py']:
        path = os.path.join(folder, f)
        if not os.path.exists(path):
            continue
        snap = {k: ns[k] for k in shared if k in ns}
        with open(path, encoding='utf-8') as fh:
            exec(compile(fh.read(), path, 'exec'), ns)
        for k, v in snap.items():
            if ns.get(k) is not v and k not in OVERRIDABLE and not k.startswith('_'):
                print(f'run.py: warning: {unit}/{f} redefines {k!r} from {shared[k]}; every file now sees the new one')
    return ns


def existing():
    return {kind: set(getattr(bpy.data, kind)) for kind in TRACKED}


def cleanup(before, keep_scene=None):
    """remove every datablock made since `before`, except a scene to keep (and what it uses)"""
    keep = bpy.data.scenes.get(keep_scene) if keep_scene else None
    kept = set()
    if keep:
        kept.add(keep)
        for o in keep.objects:
            kept.update([o, o.data] + [s.material for s in getattr(o, 'material_slots', []) if s.material])
            if o.animation_data:
                kept.add(o.animation_data.action)
                for t in o.animation_data.nla_tracks:
                    kept.update(s.action for s in t.strips)
        def walk(c):
            kept.add(c)
            for ch in c.children:
                walk(ch)
        for ch in keep.collection.children:
            walk(ch)
    win = bpy.context.window
    if win and win.scene not in before['scenes'] and win.scene is not keep:
        old = next(iter(before['scenes']), None)
        if old:
            win.scene = old
    removed = 0
    for kind in TRACKED:
        data = getattr(bpy.data, kind)
        for d in [d for d in data if d not in before[kind] and d not in kept]:
            try:
                data.remove(d)
                removed += 1
            except (ReferenceError, RuntimeError):
                pass
    return removed


if not UNIT:
    print('run.py: name a unit folder, e.g. -- harry_aj -export')
else:
    keep = '-keep' in ARGS
    if '-export' in ARGS:
        before = existing()
        g = load(UNIT, True)
        out = os.path.join(ROOT, 'public', 'defense', 'units', g['OUT'])
        try:
            print(f'{UNIT} export:', g['export_unit'](out), '->', out)
        finally:
            if not keep:
                print(f'{UNIT} export: cleaned up {cleanup(before)} datablocks')
    if '-preview' in ARGS or len([a for a in ARGS if a != '-keep']) == 1:
        before = existing()
        g = load(UNIT, False)
        if 'preview' in g:
            try:
                g['preview']()
                print(f'{UNIT} preview ->', g['OUTDIR'])
            finally:
                if not keep:
                    print(f'{UNIT} preview: cleaned up {cleanup(before)} datablocks')
        else:
            print(f'{UNIT} has no build.py, so no preview')
