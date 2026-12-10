# The Riot Guard for Wobble Defense: public/defense/enemies/guard.glb. Run by ../../units/run.py (-- enemies/guard -export).
OUT = 'guard.glb'


def export_unit(path):
    return export_foe(path, guard, guard_clips, budget=2600)
