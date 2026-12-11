# The Stone Brute for Wobble Defense: public/defense/enemies/brute.glb. Run by ../../units/run.py (-- enemies/brute -export).
OUT = 'brute.glb'


def export_unit(path):
    return export_foe(path, brute, brute_clips, budget=2600)
