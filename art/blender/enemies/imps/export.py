# The imps for Wobble Defense: public/defense/enemies/{flare,twin,sprite}.glb. Run by ../../units/run.py
# (-- enemies/imps -export). Nodes: <id> (rigged <id>_torso, _armL/R, _legL/R, _wingL/R, and _tail, or _tailL/R for
# the twin). Clips: <id>.walk.
OUTS = {
    'flare.glb': lambda path: export_foe(path, flare, flare_clips, budget=2400),
    'twin.glb': lambda path: export_foe(path, twin, twin_clips, budget=2400),
    'sprite.glb': lambda path: export_foe(path, sprite, sprite_clips, budget=1600),
}
