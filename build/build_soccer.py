import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from patchlib import Patcher
from teams import apply_team_picking
from hub_link import apply_hub_link
src, out = sys.argv[1], sys.argv[2]
P = Patcher(open(src, encoding='utf-8').read())
apply_team_picking(P, 'soccer')
if '--no-hub' not in sys.argv:
    apply_hub_link(P)
open(out, 'w', encoding='utf-8').write(P.s)
print(f'{P.n} patches applied -> {out}')
