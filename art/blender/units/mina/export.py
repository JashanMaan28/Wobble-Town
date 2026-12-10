# Mina for Wobble Defense: public/defense/units/mina.glb. Run by ../run.py (-- mina -export); built with ../hero.py.
# Nodes: mina (rigged), mina_staffR_lv<a>to<b>, mina_scarf_lv2to7, mina_hat_lv4to6 / _lv7to7 (the ice tiara),
#        mina_frostR_lv<a>to<b> (the cast's frost, hidden at rest).
# Clips: mina.idle / place / upgrade / attack (staff raised and thrust at the target, frost bursting off it).
OUT = 'mina.glb'


def export_unit(path):
    return export_hero(path, 'mina', mina, 'cast', budget=9000)
