# Mr. Sigma for Wobble Defense: public/defense/units/sigma.glb. Run by ../run.py (-- sigma -export); the rig, clip
# and export conventions are in ../rig.py, the body in ../r6.py, his look in chars.py.
#
# Nodes (glTF: Y up, the unit faces +Z), in studs inside the unit's root:
#   sigma            Mr. Sigma at the origin (the unit's body), rigged sigma_torso, _head, _armL, _armR, _legL, _legR
#   sigma_<piece>_lv<a>to<b>
#                    his beard, polo, shoes and pointer for levels a..b (chars.py), each under the body part that
#                    carries it; the game shows only the ones for the unit's level
#   sigma_dust_lv<a>to<b>
#                    a puff of chalk dust at the tip of each pointer, resting scaled to nothing
#   sigma_board      the blackboard on its easel at his left (no clips: it stays put while he turns to aim), with
#                    sigma_board_lv<n>to<n>: the formula and graph of each level
# Clips: sigma.idle (taps his pointer, looks round) / place / upgrade (a jump, a spin and both arms up: touchdown) /
#        attack (winds the pointer back and flicks it at the target, writing the function in the air, chalk flying).
OUT = 'sigma.glb'
BUDGET = {'sigma': 11000, 'sigma_board': 2200, 'formula': 900}
TAU = 2 * math.pi


def chalk_dust(c, arm, tip, a):
    """a puff of chalk dust round the pointer's tip (arm space)"""
    e = empty(f'Sigma_Dust{a}', c, tuple(tip), parent=arm)
    dust = mat('sigma_dust', (0.98, 0.98, 0.95), var=0, emit=0.9)
    for i, (x, y, z, r) in enumerate(((0, 0, 0, 0.32), (0.28, -0.1, 0.15, 0.22), (-0.26, -0.05, 0.12, 0.24), (0.1, -0.2, -0.22, 0.2),
                                      (-0.12, 0.15, 0.3, 0.18), (0.3, 0.1, -0.14, 0.16))):
        ell(f'Sigma_Dust{a}_{i}', (x, y, z), (r, r, r), c, dust, parent=e, seg=8, rings=5)
    return e


def sigma_clips(n, ranges):
    """idle: breathes, taps the pointer, looks over the class; place: drops in; upgrade: a jump and a spin with both
    arms up; attack: winds the pointer back, flicks it at the target and scribbles the function, chalk flying"""
    dusts = [f'sigma_dust_lv{a}to{z}' for a, z in ranges]
    clip('sigma', 'idle', n, {
        'sigma_torso': [(0, None, None), (1.2, (0.02, 0, 0), (0, 0, 0.035)), (2.4, None, None)],
        'sigma_head': [(0, None, None), (0.6, (0.04, 0, 0.16), None), (1.4, (-0.03, 0, -0.14), None), (2.4, None, None)],
        'sigma_armR': [(0, None, None), (0.3, (-0.18, 0, 0), None), (0.45, None, None), (0.6, (-0.18, 0, 0), None), (0.75, None, None),
                       (2.4, None, None)],
        'sigma_armL': [(0, None, None), (1.2, (-0.05, 0, 0), None), (2.4, None, None)],
    }, 2.4)
    clip('sigma', 'place', n, {
        'sigma': [(0, None, (0, 0, 2.2)), (0.25, None, None), (0.32, None, (0, 0, -0.12)), (0.42, None, (0, 0, 0.1)), (0.5, None, None)],
        'sigma_armL': [(0, (-1.0, 0, 0), None), (0.25, (-0.5, 0, 0), None), (0.5, None, None)],
        'sigma_armR': [(0, (-1.0, 0, 0), None), (0.25, (-0.5, 0, 0), None), (0.5, None, None)],
    }, 0.5)
    # touchdown: both arms straight up (his pointer with them)
    td = {'sigma_armR': ((-2.55, 0, 0), None), 'sigma_armL': ((-2.95, 0, 0), None), 'sigma_head': ((-0.2, 0, 0), None)}
    clip('sigma', 'upgrade', n, poses(
        (0, {}),
        (0.15, {'sigma': (None, (0, 0, -0.12)), 'sigma_torso': ((0.12, 0, 0), None)}),
        (0.55, plus(td, {'sigma': ((0, 0, TAU / 2), (0, 0, 0.85)), 'sigma_legL': ((-0.45, 0, 0), None), 'sigma_legR': ((-0.45, 0, 0), None)})),
        (0.95, plus(td, {'sigma': ((0, 0, TAU), None)})),
        (1.05, plus(td, {'sigma': ((0, 0, TAU), (0, 0, -0.1))})),
        (1.45, plus(td, {'sigma': ((0, 0, TAU), None)})),
        (1.7, {'sigma': ((0, 0, TAU), None)}),
    ), 1.7)
    # the shot: pointer back over his shoulder, a snap forward to point at the target, a scribble, chalk dust off
    # the tip. A clip key is an offset from rest (his arm rests at -0.5 about X, the pointer out in front).
    wind = {'sigma_armR': ((-2.1, 0, 0.1), None), 'sigma_torso': ((0, 0, -0.18), None), 'sigma_head': ((-0.08, 0, 0), None),
            'sigma_armL': ((-0.3, 0, 0.2), None)}
    point = {'sigma_armR': ((-0.45, 0, 0), None), 'sigma_torso': ((0.06, 0, 0.12), None), 'sigma_head': ((0.06, 0, 0), None),
             'sigma_armL': ((0.25, 0, 0), None)}
    puff = lambda s, d: {k: (None, (0, -d, 0.2 * d), s) for k in dusts}
    clip('sigma', 'attack', n, poses(
        (0, {}),
        (0.1, wind),
        (0.18, plus(point, puff(0.35, 0))),
        (0.26, plus(plus(point, {'sigma_armR': ((-0.12, 0.3, 0), None)}), puff(0.9, 0.35))),
        (0.34, plus(plus(point, {'sigma_armR': ((0.06, -0.3, 0), None)}), puff(1.25, 0.7))),
        (0.4, plus(point, puff(1.4, 0.9))),
        (0.41, point),
        (0.62, {}),
    ), 0.62)


def export_unit(path):
    with export_scene() as (scn, work):
        b, variants, tips = sigma(work, (0, 0, 0), 0.0)   # at the origin, facing -Y (the game's +Z)
        armR = b['arms']['R']
        dusts = [(a, z, chalk_dust(work, armR, tip, a)) for a, z, tip in tips]
        board, formulas = blackboard(work, BOARD_AT)
        scn.view_layers[0].update()
        # the variant pieces hang off body parts but are rigged as their own nodes: keep them out of the parts
        own = {o for v in variants for o in v[4]} | {o for _, _, e in dusts for o in descendants(e)}
        parts = [(p, par, piv, [o for o in objs if o not in own]) for p, par, piv, objs in body_parts('sigma', b)]
        pivot = {p: piv for p, _, piv, _ in parts}
        groups = {}
        for piece, key, a, z, objs in variants:
            groups.setdefault((piece, key, a, z), []).extend(objs)
        extra = [(f'sigma_{piece}{"" if key in ("torso", "head") else key[-1]}_lv{a}to{z}', f'sigma_{key}', pivot[f'sigma_{key}'], objs)
                 for (piece, key, a, z), objs in groups.items()]
        extra += [(f'sigma_dust_lv{a}to{z}', 'sigma_armR', e.matrix_world.translation.copy(), descendants(e)) for a, z, e in dusts]
        n = rig_actor('sigma', parts + extra, Vector((0, 0, 0)), scn, BUDGET['sigma'])
        for a, z, _ in dusts:
            hide_at_rest(n[f'sigma_dust_lv{a}to{z}'])
        sigma_clips(n, [(a, z) for a, z, _ in dusts])
        # the board: a still node beside him, a child per level for its formula and graph
        fobjs = {o for _, objs in formulas for o in objs}
        bn = merge('sigma_board', [o for o in descendants(board) if o not in fobjs], BOARD_AT.copy(), scn, BUDGET['sigma_board'])
        for lv, objs in formulas:
            fo = merge(f'sigma_board_lv{lv}to{lv}', objs, BOARD_AT.copy(), scn, BUDGET['formula'])
            fo.parent = bn
            fo.location = (0, 0, 0)
        stats = {'sigma': (tri_count(list(n.values())), len(n)), 'board': tri_count(descendants(bn)), 'nodes': sorted(n)}
        stats['bytes'] = export_glb(path, scn)
        return stats
