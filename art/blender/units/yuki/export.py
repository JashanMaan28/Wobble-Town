# Yuki for Wobble Defense: public/defense/units/yuki.glb. Run by ../run.py (-- yuki -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node yuki_<piece>[L|R]_lv<a>to<b>).
OUT = 'yuki.glb'


def export_unit(path):
    return export_hero(path, 'yuki', yuki, None, budget=9000)
