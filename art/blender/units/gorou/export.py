# Gorou for Wobble Defense: public/defense/units/gorou.glb. Run by ../run.py (-- gorou -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node gorou_<piece>[L|R]_lv<a>to<b>).
OUT = 'gorou.glb'


def export_unit(path):
    return export_hero(path, 'gorou', gorou, 'punch', budget=9000)
