# The Cloud Monk for Wobble Defense: public/defense/enemies/monk.glb. Run by ../../units/run.py (-- enemies/monk -export).
OUT = 'monk.glb'


def export_unit(path):
    return export_foe(path, monk, monk_clips, budget=2600)
