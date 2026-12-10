# Akari for Wobble Defense: public/defense/units/akari.glb. Run by ../run.py (-- akari -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node akari_<piece>[L|R]_lv<a>to<b>).
OUT = 'akari.glb'


def export_unit(path):
    return export_hero(path, 'akari', akari, 'cast', budget=9500)
