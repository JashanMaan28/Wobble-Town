# Kaede for Wobble Defense: public/defense/units/kaede.glb. Run by ../run.py (-- kaede -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node kaede_<piece>[L|R]_lv<a>to<b>).
OUT = 'kaede.glb'


def export_unit(path):
    return export_hero(path, 'kaede', kaede, 'cast', budget=9500)
