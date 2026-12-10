# The Glacier Golem for Wobble Defense: public/defense/enemies/golem.glb. Run by ../../units/run.py (-- enemies/golem -export).
OUT = 'golem.glb'


def export_unit(path):
    return export_foe(path, golem, golem_clips, budget=2800)
