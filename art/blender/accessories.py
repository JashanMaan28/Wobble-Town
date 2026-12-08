# Wobble Town avatar accessories, modelled in Blender from code.
#
#   blender -b --factory-startup --python art/blender/accessories.py                     every item -> public/avatar/*.glb
#   blender -b --factory-startup --python art/blender/accessories.py -- -preview         every item, contact sheets only
#   blender -b --factory-startup --python art/blender/accessories.py -- hair kpop cap    just these categories / ids (sheets only)
#   blender -b --factory-startup --python art/blender/accessories.py -- face -export     rebuild one category's file
#
# (or with Blender's Python module: python3.11 -m pip install bpy, then python3.11 art/blender/accessories.py ...)
#
# The items live in hair.py, hats.py, face.py, neck.py, shoulder.py and back.py; common.py has the shape helpers,
# the painted materials, the bake and the export; preview.py renders contact sheets. See README.md.

import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import ARGS, EXPORT, ITEMS, ONLY, TMP, bake_item, export  # noqa: E402
import hair, hats, face, neck, shoulder, back  # noqa: E402,F401  (they register their items)
from preview import preview  # noqa: E402

t0 = time.time()
picked = [(c, i, fn) for c, i, fn in ITEMS if not ONLY or i in ONLY or c in ONLY]
for cat, iid, fn in picked:
    print(f'{cat}/{iid}', flush=True)
    random.seed(sum(map(ord, cat + iid)))
    bake_item(cat, iid, fn())
print(f'built {len(picked)} items in {time.time() - t0:.0f}s', flush=True)
if '-export' in ARGS or not (ONLY or '-preview' in ARGS):
    export()                                             # (with ids given: only their categories' files, and only them)
else:
    preview()
    print('sheets in', TMP)
