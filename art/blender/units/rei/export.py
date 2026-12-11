# Rei for Wobble Defense: public/defense/units/rei.glb. Run by ../run.py (-- rei -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node rei_<piece>[L|R]_lv<a>to<b>).
OUT = 'rei.glb'


def export_unit(path):
    return export_hero(path, 'rei', rei, 'throw', budget=9000)
