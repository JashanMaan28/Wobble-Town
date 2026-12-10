# Sora for Wobble Defense: public/defense/units/sora.glb. Run by ../run.py (-- sora -export); built with ../hero.py, the look
# in chars.py (its pieces by level are listed there; each is a node sora_<piece>[L|R]_lv<a>to<b>).
OUT = 'sora.glb'


def export_unit(path):
    return export_hero(path, 'sora', sora, 'blast', budget=9000)
