# Zero for Wobble Defense: public/defense/units/zero.glb. Run by ../run.py (-- zero -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node zero_<piece>[L|R]_lv<a>to<b>).
OUT = 'zero.glb'


def export_unit(path):
    return export_hero(path, 'zero', zero, 'reap', budget=9500)
