# Hana for Wobble Defense: public/defense/units/hana.glb. Run by ../run.py (-- hana -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node hana_<piece>[L|R]_lv<a>to<b>).
OUT = 'hana.glb'


def export_unit(path):
    return export_hero(path, 'hana', hana, 'cast', budget=9000)
