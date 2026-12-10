# The Oni Warlord for Wobble Defense: public/defense/enemies/oni.glb. Run by ../../units/run.py (-- enemies/oni -export).
OUT = 'oni.glb'


def export_unit(path):
    return export_foe(path, oni, oni_clips, budget=7000)
