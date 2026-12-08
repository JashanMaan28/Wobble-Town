# Harry & AJ for Wobble Defense: public/defense/units/harry.glb. Run by ../run.py (-- harry_aj -export); the
# rig, clip and export conventions are in ../rig.py, the body and posing tools in ../r6.py and
# ../gunner.py.
#
# Nodes (glTF: Y up, the unit faces +Z), in studs inside the unit's root:
#   harry            Harry at the origin (the unit's body: named after the unit), rigged harry_torso, _head,
#                    _armL, _armR, _legL, _legR, plus harry_phone (in his right hand, shown while AJ is out)
#   aj               AJ behind the tree (a companion: the game turns him where he stands), rigged the same way
#                    plus aj_rifle and aj_flash; aj_muzzle marks the barrel's end
#   tree_lv<a>to<b>  the plot and tree of each tier, shown at levels a..b (TREE_LEVELS); its <node>_fruit<i> empties
#                    mark the fruit spots (scale = size). The stash mechanic's view hangs fruit on the one on show.
# Clips: harry.idle / place / harvest / upgrade / summoned (on his phone),
#        aj.idle / attack / summon (jumps out front) / summoned / summoned_attack / dismiss (jumps back).
OUT = 'harry.glb'
TREE_AT = Vector((2.9, 1.7, 0))       # the plot centre, beside and behind Harry (modelling units)
AJ_AT = Vector((4.4, 3.7, 0))         # AJ behind the tree
BUDGET = {'harry': 5000, 'aj': 7000, 1: 700, 2: 1600, 3: 2600, 4: 4000, 5: 5000, 6: 7000}
# the upgrade levels each tree tier shows at (0 placed .. 6 top, 7 awakened)
TREE_LEVELS = {1: (0, 0), 2: (1, 1), 3: (2, 2), 4: (3, 4), 5: (5, 5), 6: (6, 7)}
TAU = 2 * math.pi
PHONE_HAND = (-0.95, -1.2, 3.3)       # Harry's right hand on his phone (body space)
FRONT = (-0.35, -3.7, 0.0)            # summoned: AJ's move from behind the tree to in front of it (studs)


def phone(h, work):
    """Harry's phone, in his right hand as he holds it while AJ is out. Returns (its empty, the arm's turn)"""
    ph = empty('Harry_Phone', work, h['root'].matrix_world @ Vector(PHONE_HAND) + Vector((0.08, -0.14, 0.55)), rot=(0.45, 0, -0.2))
    case = mat('harry_phone', (0.2, 0.42, 0.9), rough=0.35)   # a bright case reads from the game camera
    screen = mat('harry_screen', (0.55, 0.85, 1.0), emit=1.6)
    rbox('Harry_PhoneCase', (0.68, 0.1, 1.16), (0, 0, 0), 0.08, work, case, parent=ph)
    rbox('Harry_PhoneScreen', (0.58, 0.02, 1.0), (0, 0.055, 0), 0.04, work, screen, parent=ph)
    return ph, hand_prop(h, 'R', PHONE_HAND, ph)


def harry_clips(n, phone_turn):
    """Harry: breathes and tips his cap; jumps for joy on a harvest; spins on an upgrade; drops in when placed;
    on his phone while AJ is out"""
    clip('harry', 'idle', n, {
        'harry_torso': [(0, None, None), (1.0, (0.02, 0, 0), (0, 0, 0.035)), (2.0, None, None)],
        'harry_head': [(0, None, None), (0.6, (0.06, 0, 0.04), None), (1.4, (-0.02, 0, -0.04), None), (2.0, None, None)],
        'harry_armR': [(0, None, None), (0.5, (0, 0, 0.12), None), (0.8, (0, 0, -0.04), None), (1.1, None, None), (2.0, None, None)],
        'harry_armL': [(0, None, None), (1.0, (-0.06, 0, 0), None), (2.0, None, None)],
    }, 2.0)
    clip('harry', 'harvest', n, {
        'harry': [(0, None, None), (0.12, None, (0, 0, -0.08)), (0.35, None, (0, 0, 0.55)), (0.6, None, None), (0.7, None, (0, 0, -0.06)), (0.9, None, None)],
        'harry_armL': [(0, None, None), (0.25, (0, -2.7, 0), None), (0.45, (0, -2.4, 0), None), (0.65, (0, -2.7, 0), None), (0.9, None, None)],
        'harry_armR': [(0, None, None), (0.25, (0.5, 0, 0.3), None), (0.65, (0.5, 0, 0.3), None), (0.9, None, None)],
        'harry_legL': [(0, None, None), (0.35, (-0.4, 0, 0), None), (0.6, None, None)],
        'harry_legR': [(0, None, None), (0.35, (0.3, 0, 0), None), (0.6, None, None)],
        'harry_head': [(0, None, None), (0.35, (-0.2, 0, 0), None), (0.9, None, None)],
    }, 0.9)
    clip('harry', 'upgrade', n, {
        'harry': [(0, None, None), (0.15, None, (0, 0, -0.1)), (0.55, (0, 0, TAU / 2), (0, 0, 0.9)), (0.95, (0, 0, TAU), None), (1.05, (0, 0, TAU), (0, 0, -0.08)), (1.2, (0, 0, TAU), None)],
        'harry_armL': [(0, None, None), (0.3, (0, -1.4, 0), None), (0.95, (0, -1.4, 0), None), (1.2, None, None)],
        'harry_legL': [(0, None, None), (0.55, (-0.5, 0, 0), None), (0.95, None, None)],
        'harry_legR': [(0, None, None), (0.55, (-0.5, 0, 0), None), (0.95, None, None)],
    }, 1.2)
    clip('harry', 'place', n, {
        'harry': [(0, None, (0, 0, 2.2)), (0.25, None, None), (0.32, None, (0, 0, -0.1)), (0.42, None, (0, 0, 0.12)), (0.5, None, None)],
        'harry_armL': [(0, (0, -1.2, 0), None), (0.25, (0, -0.6, 0), None), (0.5, None, None)],
    }, 0.5)
    # while AJ is out: phone up, head down, thumb tapping away
    on = {
        'harry_armR': (tuple(phone_turn.to_euler('XYZ')), None),
        'harry_phone': (None, None, 1.0),
        'harry_head': ((0.4, 0, -0.22), None),
        'harry_armL': ((0.05, 0, -0.08), None),
    }
    tap = plus(on, {'harry_armR': ((0.06, 0, 0), None)})
    clip('harry', 'summoned', n, poses(
        (0, on), (0.3, tap), (0.45, on), (0.6, tap), (0.75, on),
        (1.2, plus(on, {'harry_head': ((0.05, 0, 0.08), None), 'harry_torso': (None, (0, 0, 0.03))})), (1.8, on),
    ), 1.8)


def aj_clips(n, aimed, kick):
    """AJ: sways with the rifle and looks around; jumps out in front of the tree when summoned and back behind it
    when dismissed; aims and fires (muzzle flash, recoil) on every shot"""
    clip('aj', 'idle', n, {
        'aj_torso': [(0, None, None), (1.2, (0.015, 0, 0.04), (0, 0, 0.03)), (2.4, None, None)],
        'aj_head': [(0, None, None), (0.7, (0, 0, 0.18), None), (1.5, (0.04, 0, -0.14), None), (2.4, None, None)],
    }, 2.4)
    out = plus(aimed, {'aj': (None, FRONT)})
    fire, settle = shot('aj', kick)
    f = 1 / FPS
    # from low ready: snap up to aim, fire, hold the aim a moment (the game fades back to idle after)
    clip('aj', 'attack', n, poses(
        (0, {}), (2 * f, aimed), (3 * f, plus(aimed, fire)), (4 * f, plus(aimed, settle)), (5 * f, aimed), (0.4, aimed),
    ), 0.4)
    # already aiming, out in front
    clip('aj', 'summoned_attack', n, poses(
        (0, out), (f, plus(out, fire)), (2 * f, plus(out, settle)), (3 * f, out), (0.3, out),
    ), 0.3)
    clip('aj', 'summoned', n, poses(
        (0, out), (1.0, plus(out, {'aj_torso': (None, (0, 0, 0.03)), 'aj_head': ((0.02, 0, 0.05), None)})), (2.0, out),
    ), 2.0)
    crouch = {'aj_torso': ((0.18, 0, 0), None), 'aj_head': ((-0.1, 0, 0), None)}
    tuck = {'aj_legL': ((-0.7, 0, 0), None), 'aj_legR': ((-0.35, 0, 0), None), 'aj_torso': ((-0.08, 0, 0), None)}
    mid = (FRONT[0] * 0.5 + 1.7, FRONT[1] * 0.5, 2.8)   # up and around the side of the canopy
    clip('aj', 'summon', n, poses(
        (0, {}),
        (0.12, plus(crouch, {'aj': (None, (0, 0, -0.12))})),
        (0.4, plus(tuck, {'aj': (None, mid)})),
        (0.66, plus(plus(out, crouch), {'aj': (None, (0, 0, -0.15))})),
        (0.85, out),
    ), 0.85)
    clip('aj', 'dismiss', n, poses(
        (0, out),
        (0.14, plus(crouch, {'aj': (None, (FRONT[0], FRONT[1], -0.12))})),
        (0.42, plus(tuck, {'aj': (None, mid)})),
        (0.68, plus(crouch, {'aj': (None, (0, 0, -0.15))})),
        (0.88, {}),
    ), 0.88)


def export_unit(path):
    with export_scene() as (scn, work):
        stats = {}
        h = harry(work, (0, 0, 0), 0.0)                 # Harry at the origin, facing -Y (the game's +Z)
        a = aj(work, tuple(AJ_AT), 0.0)
        gun = rifle('AJ_Rifle', work, a['root'])
        hands = hold_low_ready(a, gun)
        ph, phone_turn = phone(h, work)
        fl = muzzle_flash('AJ_Flash', work, gun, (4.15, 0, 0.55))
        aimed, kick = two_hand_aim('aj', a, gun, hands)
        trees = []
        for t in range(1, 7):
            e = empty(f'tierroot{t}', work, (TREE_AT.x, TREE_AT.y - PLOT_Y, 0))
            plot(f'Plot{t}', work, e, tree_mats(), t, base=False)
            trees.append((t, e, tree(t, work, e)))
        scn.view_layers[0].update()
        grip = gun.matrix_world.translation.copy()
        flash_objs = descendants(fl)
        hn = rig_actor('harry', body_parts('harry', h, [('harry_phone', 'harry_armR', ph.matrix_world.translation.copy(), descendants(ph))]),
                       Vector((0, 0, 0)), scn, BUDGET['harry'])
        an = rig_actor('aj', body_parts('aj', a, [('aj_rifle', 'aj_torso', grip, [o for o in descendants(gun) if o not in flash_objs]),
                                                  ('aj_flash', 'aj_rifle', fl.matrix_world.translation.copy(), flash_objs)]),
                       AJ_AT.copy(), scn, BUDGET['aj'])
        hide_at_rest(hn['harry_phone'])
        hide_at_rest(an['aj_flash'])
        marker('aj_muzzle', an['aj_rifle'], gun.matrix_world @ Vector((3.6, 0, 0.55)), grip, 1.0, scn)
        for t, e, slots in trees:
            tn = merge(level_name('tree', *TREE_LEVELS[t]), descendants(e), TREE_AT.copy(), scn, BUDGET[t])
            for i, (x, y, z, sz) in enumerate(slots):
                marker(f'{tn.name}_fruit{i}', tn, e.matrix_world @ Vector((x, y, z)), TREE_AT, 0.5 * sz * S, scn)
            stats[tn.name] = (tri_count([tn]), len(slots))
        stats['harry'] = (tri_count(list(hn.values())), len(hn))
        stats['aj'] = (tri_count(list(an.values())), len(an))
        harry_clips(hn, phone_turn)
        aj_clips(an, aimed, kick)
        stats['bytes'] = export_glb(path, scn)
        return stats
