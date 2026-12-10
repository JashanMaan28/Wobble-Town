# Taro for Wobble Defense: public/defense/units/taro.glb. Run by ../run.py (-- taro -export); built with ../hero.py.
# Nodes: taro (rigged), taro_wraps[L|R]_lv<a>to<b>, taro_beads_lv2to7, taro_mantle_lv7to7, taro_circlet_lv7to7,
#        taro_hit_lv<a>to<b> (the punches' burst, hidden at rest).
# Clips: taro.idle / place / upgrade / attack (a straight right and a left, a burst on each).
OUT = 'taro.glb'


def export_unit(path):
    return export_hero(path, 'taro', taro, 'punch', budget=8000)
