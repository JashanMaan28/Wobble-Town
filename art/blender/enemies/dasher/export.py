# The Leaf Dasher for Wobble Defense: public/defense/enemies/dasher.glb. Run by ../../units/run.py (-- enemies/dasher -export).
OUT = 'dasher.glb'


def export_unit(path):
    return export_foe(path, dasher, dasher_clips, budget=2200)
