# The Plated Mech for Wobble Defense: public/defense/enemies/mech.glb. Run by ../../units/run.py (-- enemies/mech -export).
OUT = 'mech.glb'


def export_unit(path):
    return export_foe(path, mech, mech_clips, budget=2800)
