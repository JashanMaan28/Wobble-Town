# Aya for Wobble Defense: public/defense/units/aya.glb. Run by ../run.py (-- aya -export); built with ../hero.py.
# Nodes: aya (rigged), aya_bowL_lv<a>to<b>, aya_ribbon_lv2to7, aya_pins_lv4to7, aya_cape_lv7to7, aya_shot_lv<a>to<b>.
# Clips: aya.idle / place / upgrade / attack (bow up, a draw to the cheek and a loose, the shot streaking off).
OUT = 'aya.glb'


def export_unit(path):
    return export_hero(path, 'aya', aya, 'draw', budget=9000)
