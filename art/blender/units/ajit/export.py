# Ajit for Wobble Defense: public/defense/units/ajit.glb. Run by ../run.py (-- ajit -export); the rig, clip and
# export conventions are in ../rig.py, the body in ../r6.py.
#
# Nodes (glTF: Y up, the unit faces +Z), in studs inside the unit's root:
#   ajit             Ajit at the origin (the unit's body), rigged ajit_torso, _head, _armL, _armR, _legL, _legR
#   ajit_<piece>_lv<a>to<b>
#                    the outfit and eyes for levels a..b (chars.py: AJIT_WHITENS and the eyes), each under the body
#                    part that carries it; the game shows only the ones for the unit's level
#   ajit_mouth       his mouth hanging open (asleep), resting scaled to nothing
#   ajit_wave        the air blast of his hip thrust, resting scaled to nothing
# Clips: ajit.idle (nodding off on his feet) / place / upgrade / attack (the hip thrust) / doze (falls asleep,
#        then the `asleep` loop: head back, mouth open) / asleep / wake (jolts up).
OUT = 'ajit.glb'
BUDGET = {'ajit': 9000}
TAU = 2 * math.pi
MOUTH_AT = (0, -0.68, 0.4)       # head space
WAVE_AT = Vector((0, -1.1, 1.52))   # world: in front of his hips


def open_mouth(b, c):
    e = empty('Ajit_MouthOpen', c, MOUTH_AT, parent=b['head'])
    k = M()
    ell('Ajit_MouthHole', (0, 0, 0), (0.17, 0.05, 0.14), c, k['mouth'], parent=e, seg=12, rings=8)
    rbox('Ajit_Teeth', (0.22, 0.03, 0.04), (0, -0.03, 0.1), 0.015, c, k['teeth'], parent=e, cuts=1)
    return e


def air_wave(c):
    e = empty('Ajit_Wave', c, tuple(WAVE_AT))
    glow = mat('ajit_wave', (0.78, 0.92, 1.0), var=0, emit=1.4)
    ring = mat('ajit_wave_rim', (1.0, 1.0, 1.0), var=0, emit=2.0)
    ell('Ajit_WaveDisc', (0, 0, 0), (0.9, 0.04, 0.62), c, glow, parent=e, seg=20, rings=8)
    for i in range(10):   # a rim of puffs round the disc
        a = TAU * i / 10
        ell(f'Ajit_WavePuff{i}', (math.cos(a) * 1.0, 0, math.sin(a) * 0.7), (0.2, 0.08, 0.16), c, ring, parent=e, seg=8, rings=5)
    return e


def ajit_clips(n):
    """Ajit: nods off on his feet; drops in when placed; spins and flexes on an upgrade; hip-thrusts a blast of air
    on every attack; falls asleep head back, mouth open (like on the bus) and jolts awake"""
    clip('ajit', 'idle', n, {
        'ajit_torso': [(0, None, None), (1.2, (0.03, 0, 0), (0, 0, 0.03)), (2.6, None, None)],
        'ajit_head': [(0, None, None), (0.9, (0.2, 0, 0.05), None), (1.6, (0.34, 0, 0.07), None), (1.72, (-0.1, 0, -0.02), None),
                      (2.1, (0, 0, 0), None), (2.6, None, None)],
    }, 2.6)
    clip('ajit', 'place', n, {
        'ajit': [(0, None, (0, 0, 2.2)), (0.25, None, None), (0.32, None, (0, 0, -0.1)), (0.42, None, (0, 0, 0.12)), (0.5, None, None)],
        'ajit_armL': [(0, (-1.2, 0, 0.4), None), (0.25, (-0.6, 0, 0), None), (0.5, None, None)],
        'ajit_armR': [(0, (-1.2, 0, -0.4), None), (0.25, (-0.6, 0, 0), None), (0.5, None, None)],
    }, 0.5)
    flex = {'ajit_armL': ((-0.4, -2.3, 0), None), 'ajit_armR': ((-0.4, 2.3, 0), None), 'ajit_head': ((-0.15, 0, 0), None)}
    clip('ajit', 'upgrade', n, poses(
        (0, {}),
        (0.15, {'ajit': (None, (0, 0, -0.1))}),
        (0.55, plus(flex, {'ajit': ((0, 0, TAU / 2), (0, 0, 0.9)), 'ajit_legL': ((-0.5, 0, 0), None), 'ajit_legR': ((-0.5, 0, 0), None)})),
        (0.95, plus(flex, {'ajit': ((0, 0, TAU), None)})),
        (1.05, plus(flex, {'ajit': ((0, 0, TAU), (0, 0, -0.08))})),
        (1.4, plus(flex, {'ajit': ((0, 0, TAU), None)})),
        (1.6, {'ajit': ((0, 0, TAU), None)}),
    ), 1.6)
    # the hip thrust: hips back and arms forward, then hips snap forward, arms fling back, a blast of air rolls out
    wind = {'ajit': (None, (0, 0.28, -0.1)), 'ajit_torso': ((0.3, 0, 0), None), 'ajit_head': ((-0.2, 0, 0), None),
            'ajit_armR': ((-0.8, 0, -0.1), None), 'ajit_armL': ((-0.8, 0, 0.1), None)}
    thrust = {'ajit': (None, (0, -0.5, 0.05)), 'ajit_torso': ((-0.45, 0, 0), None), 'ajit_head': ((0.32, 0, 0), None),
              'ajit_armR': ((1.0, 0, -0.4), None), 'ajit_armL': ((1.0, 0, 0.4), None),
              'ajit_legR': ((0.3, 0, 0), None), 'ajit_legL': ((0.3, 0, 0), None)}
    clip('ajit', 'attack', n, poses(
        (0, {}),
        (0.13, wind),
        (0.2, plus(thrust, {'ajit_wave': (None, (0, -0.2, 0), 0.5)})),
        (0.28, plus(thrust, {'ajit_wave': (None, (0, -1.4, 0), 1.25)})),
        (0.36, plus(thrust, {'ajit_wave': (None, (0, -2.6, 0), 1.7)})),
        (0.37, thrust),
        (0.6, {}),
    ), 0.6)
    asleep = {'ajit_head': ((-0.55, 0, 0.22), None), 'ajit_torso': ((-0.14, 0, 0), (0, 0, -0.05)), 'ajit': (None, (0, 0, -0.06)),
              'ajit_armR': ((0.3, 0, 0.1), None), 'ajit_armL': ((0.3, 0, -0.1), None), 'ajit_mouth': (None, None, 1.0)}
    clip('ajit', 'doze', n, poses(
        (0, {}),
        (0.3, {'ajit_head': ((0.4, 0, 0.05), None)}),            # nods forward...
        (0.45, {'ajit_head': ((0.25, 0, 0.05), None)}),
        (0.9, asleep),                                            # ...and flops back, mouth open
    ), 0.9)
    clip('ajit', 'asleep', n, poses(
        (0, asleep),
        (1.4, plus(asleep, {'ajit_torso': (None, (0, 0, 0.05)), 'ajit_head': ((-0.06, 0, 0.03), None), 'ajit_mouth': (None, None, 1.2)})),
        (2.8, asleep),
    ), 2.8)
    startled = {'ajit': (None, (0, 0, 0.55)), 'ajit_head': ((0.12, 0, 0), None),
                'ajit_armR': ((-1.7, 0, -0.6), None), 'ajit_armL': ((-1.7, 0, 0.6), None),
                'ajit_legR': ((-0.3, 0, 0), None), 'ajit_legL': ((0.2, 0, 0), None)}
    clip('ajit', 'wake', n, poses(
        (0, asleep),
        (0.12, startled),
        (0.3, {'ajit': (None, (0, 0, 0.08))}),
        (0.4, {'ajit': (None, (0, 0, -0.05))}),
        (0.6, {}),
    ), 0.6)


def export_unit(path):
    with export_scene() as (scn, work):
        b, variants = ajit(work, (0, 0, 0), 0.0)   # at the origin, facing -Y (the game's +Z)
        mouth = open_mouth(b, work)
        wave = air_wave(work)
        scn.view_layers[0].update()
        # the variant pieces hang off body parts but are rigged as their own nodes: keep them out of the parts
        own = {o for v in variants for o in v[4]} | set(descendants(mouth))
        parts = [(p, par, piv, [o for o in objs if o not in own]) for p, par, piv, objs in body_parts('ajit', b)]
        pivot = {p: piv for p, _, piv, _ in parts}
        groups = {}
        for piece, key, a, z, objs in variants:
            groups.setdefault((piece, key, a, z), []).extend(objs)
        extra = [(level_name(f'ajit_{piece}{"" if key in ("torso", "head") else key[-1]}', a, z), f'ajit_{key}', pivot[f'ajit_{key}'], objs)
                 for (piece, key, a, z), objs in groups.items()]
        extra += [('ajit_mouth', 'ajit_head', mouth.matrix_world.translation.copy(), descendants(mouth)),
                  ('ajit_wave', None, wave.matrix_world.translation.copy(), descendants(wave))]
        n = rig_actor('ajit', parts + extra, Vector((0, 0, 0)), scn, BUDGET['ajit'])
        hide_at_rest(n['ajit_mouth'])
        hide_at_rest(n['ajit_wave'])
        ajit_clips(n)
        stats = {'ajit': (tri_count(list(n.values())), len(n)), 'nodes': sorted(n)}
        stats['bytes'] = export_glb(path, scn)
        return stats
