# The Chrome Shogun for Wobble Defense: public/defense/enemies/shogun.glb. Run by ../../units/run.py (-- enemies/shogun -export).
OUT = 'shogun.glb'


def export_unit(path):
    return export_foe(path, shogun, shogun_clips, budget=7000)
