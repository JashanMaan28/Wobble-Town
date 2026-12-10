# Ryuu for Wobble Defense: public/defense/units/ryuu.glb. Run by ../run.py (-- ryuu -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node ryuu_<piece>[L|R]_lv<a>to<b>).
OUT = 'ryuu.glb'


def export_unit(path):
    return export_hero(path, 'ryuu', ryuu, 'thrust', budget=9500)
