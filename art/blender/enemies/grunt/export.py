# The Petal Grunt for Wobble Defense: public/defense/enemies/grunt.glb. Run by ../../units/run.py (-- enemies/grunt -export).
# Nodes: grunt (rigged grunt_torso, _head, _armL/R, _legL/R). Clips: grunt.walk.
OUT = 'grunt.glb'


def export_unit(path):
    return export_foe(path, grunt, grunt_clips, budget=2400)
