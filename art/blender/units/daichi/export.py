# Daichi for Wobble Defense: public/defense/units/daichi.glb. Run by ../run.py (-- daichi -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node daichi_<piece>[L|R]_lv<a>to<b>).
OUT = 'daichi.glb'


def export_unit(path):
    return export_hero(path, 'daichi', daichi, 'slam', budget=9500)
