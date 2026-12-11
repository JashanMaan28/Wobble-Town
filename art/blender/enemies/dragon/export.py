# The Eclipse Dragon for Wobble Defense: public/defense/enemies/dragon.glb. Run by ../../units/run.py (-- enemies/dragon -export).
OUT = 'dragon.glb'


def export_unit(path):
    return export_foe(path, dragon, dragon_clips, budget=8000)
