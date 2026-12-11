# The Frost Wisp for Wobble Defense: public/defense/enemies/wisp.glb. Run by ../../units/run.py (-- enemies/wisp -export).
OUT = 'wisp.glb'


def export_unit(path):
    return export_foe(path, wisp, wisp_clips, budget=2200)
