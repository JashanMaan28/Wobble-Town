# The Moss Troll for Wobble Defense: public/defense/enemies/troll.glb. Run by ../../units/run.py (-- enemies/troll -export).
OUT = 'troll.glb'


def export_unit(path):
    return export_foe(path, troll, troll_clips, budget=2600)
