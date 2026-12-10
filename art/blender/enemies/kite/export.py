# The Storm Kite for Wobble Defense: public/defense/enemies/kite.glb. Run by ../../units/run.py (-- enemies/kite -export).
OUT = 'kite.glb'


def export_unit(path):
    return export_foe(path, kite, kite_clips, budget=1800)
