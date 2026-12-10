# Bo for Wobble Defense: public/defense/units/bo.glb. Run by ../run.py (-- bo -export); built with ../hero.py.
# Nodes: bo (rigged), bo_abacusR_lv0to5 / _lv6to7, bo_hat_lv3to5 / _lv6to7, bo_pouch_lv0to3 / _lv4to7,
#        bo_ledgerL_lv7to7, bo_trim_lv7to7.
# Clips: bo.idle / place / upgrade. A farm: no attack.
OUT = 'bo.glb'


def export_unit(path):
    return export_hero(path, 'bo', bo, None, budget=8000, top_arm=-2.2)
