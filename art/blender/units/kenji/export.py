# Kenji for Wobble Defense: public/defense/units/kenji.glb. Run by ../run.py (-- kenji -export); built with
# ../hero.py (rig, clips, export), his look in chars.py.
# Nodes: kenji (rigged kenji_torso, _head, _armL/R, _legL/R), kenji_katanaR_lv<a>to<b>, kenji_band_lv2to7,
#        kenji_haori[L|R]_lv<a>to<b>, kenji_slash_lv<a>to<b> (the slash, hidden at rest).
# Clips: kenji.idle / place / upgrade / attack (a cut down and across, the slash flashing in front of him).
OUT = 'kenji.glb'


def export_unit(path):
    return export_hero(path, 'kenji', kenji, 'slash', budget=9000)
