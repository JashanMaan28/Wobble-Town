# The Sky Drone for Wobble Defense: public/defense/enemies/drone.glb. Run by ../../units/run.py (-- enemies/drone -export).
OUT = 'drone.glb'


def export_unit(path):
    return export_foe(path, drone, drone_clips, budget=2200)
