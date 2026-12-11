# The Neon Biker for Wobble Defense: public/defense/enemies/biker.glb. Run by ../../units/run.py (-- enemies/biker -export).
OUT = 'biker.glb'


def export_unit(path):
    return export_foe(path, biker, biker_clips, budget=2800)
