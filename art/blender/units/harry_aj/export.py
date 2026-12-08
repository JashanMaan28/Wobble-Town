# Exports the Harry & AJ unit for Wobble Defense: public/defense/units/harry.glb (see ../rig.py for the rig
# and clip conventions). Run after lib.py, chars.py, trees.py and ../rig.py with EXPORT = True, or headless:
#   blender -b --factory-startup --python art/blender/units/harry_aj/run.py -- -export
#
# Nodes (glTF: Y up, the unit faces +Z), in studs inside the unit's root:
#   harry            Harry at the origin, rigged (harry_torso, _head, _armL, _armR, _legL, _legR): turns toward targets
#   harry_phone      Harry's phone, in his right hand; shown only while AJ is out (summoned)
#   aj               AJ behind the tree, rigged the same way plus aj_rifle; aj_muzzle marks the barrel's end
#   aj_flash         the muzzle flash, shown for a frame or two of each shot
#   tree1 .. tree6   the plot and tree of each tier; tree<n>_fruit<i> empties mark the fruit spots (scale = size)
# Clips: harry.idle / place / harvest / upgrade / summoned (on his phone),
#        aj.idle / attack / summon (jumps out front) / summoned / summoned_attack / dismiss (jumps back).
# Every material is a flat colour: the game swaps each for its shared MaterialLib material of that colour.
import math

from mathutils import Euler, Matrix, Quaternion, Vector

S = 0.62                              # preview units -> studs
TREE_AT = Vector((2.9, 1.7, 0))       # the plot centre, beside and behind Harry (Blender coords, preview units)
AJ_AT = Vector((4.4, 3.7, 0))         # AJ behind the tree
BUDGET = {'harry': 5000, 'aj': 7000, 'tree1': 700, 'tree2': 1600, 'tree3': 2600, 'tree4': 4000, 'tree5': 5000, 'tree6': 7000}
TAU = 2 * math.pi


def body_parts(actor, b, extra=()):
    """the R6 parts of a body() result, pivots in world space"""
    root = b['root'].matrix_world
    head, arms, legs = b['head'], b['arms'], b['legs']
    t = f'{actor}_torso'
    return [
        (t, None, root @ Vector((0, 0, 2)), descendants(b['torso'])),
        (f'{actor}_head', t, head.matrix_world.translation.copy(), descendants(head)),
        (f'{actor}_armR', t, arms['R'].matrix_world.translation.copy(), descendants(arms['R'])),
        (f'{actor}_armL', t, arms['L'].matrix_world.translation.copy(), descendants(arms['L'])),
        (f'{actor}_legR', None, legs['R'].matrix_world.translation.copy(), descendants(legs['R'])),
        (f'{actor}_legL', None, legs['L'].matrix_world.translation.copy(), descendants(legs['L'])),
        *extra,
    ]


PHONE_HAND = Vector((-0.95, -1.2, 3.3))   # Harry's right hand on his phone (body space)
AIM_YAW = -0.5                           # AJ's bladed aiming stance: his left shoulder forward
FRONT = (-0.35, -3.7, 0.0)               # summoned: AJ's move from behind the tree to in front of it (studs)


def rel(q, parent_q):
    """a world-space turn as the key of a node whose parent is turned by parent_q"""
    return tuple((parent_q.inverted() @ q).to_euler('XYZ'))


def phone(h, work):
    """Harry's phone, modelled in his hand as he holds it, then carried back with his arm to its rest pose.
    Returns (the phone's root empty, the arm's turn from rest to holding it)"""
    SC.view_layers[0].update()
    M = h['root'].matrix_world
    arm = h['arms']['R']
    s = arm.matrix_world.translation.copy()
    hand = M @ PHONE_HAND
    q = (arm.matrix_world.to_3x3() @ Vector((0, 0, -1))).rotation_difference(hand - s)
    ph = empty('Harry_Phone', work, hand + Vector((0.08, -0.14, 0.55)), rot=(0.45, 0, -0.2))
    case = mat('harry_phone', (0.2, 0.42, 0.9), rough=0.35)   # a bright case reads from the game camera
    screen = mat('harry_screen', (0.55, 0.85, 1.0), emit=1.6)
    rbox('Harry_PhoneCase', (0.68, 0.1, 1.16), (0, 0, 0), 0.08, work, case, parent=ph)
    rbox('Harry_PhoneScreen', (0.58, 0.02, 1.0), (0, 0.055, 0), 0.04, work, screen, parent=ph)
    SC.view_layers[0].update()   # ph.matrix_world is stale until then
    back = Matrix.Translation(s) @ q.inverted().to_matrix().to_4x4() @ Matrix.Translation(-s)
    ph.matrix_world = back @ ph.matrix_world
    return ph, q


def flash(gun, work):
    """the muzzle flash: a star of light at the barrel's end, built along the rifle (barrel = its +X)"""
    fl = empty('AJ_Flash', work, (4.15, 0, 0.55), parent=gun)
    hot = mat('aj_flash', (1.0, 0.86, 0.4), emit=8.0, emit_col=(1.0, 0.72, 0.25))
    core = mat('aj_flash_core', (1.0, 0.97, 0.85), emit=10.0)
    rbox('AJ_FlashLong', (1.1, 0.26, 0.26), (0.1, 0, 0), 0.1, work, hot, parent=fl)
    rbox('AJ_FlashUp', (0.3, 0.16, 0.9), (0, 0, 0), 0.07, work, hot, rot=(0.785, 0, 0), parent=fl)
    rbox('AJ_FlashSide', (0.3, 0.16, 0.9), (0, 0, 0), 0.07, work, hot, rot=(-0.785, 0, 0), parent=fl)
    rbox('AJ_FlashCore', (0.42, 0.42, 0.42), (-0.05, 0, 0), 0.18, work, core, parent=fl)
    return fl


def aim(a, gun):
    """AJ aiming down the barrel (bladed, rifle at the shoulder, both hands on it, like a shooter in a Roblox
    tower defense). Returns ({node: (rot, loc)}, the recoil kick as a torso-space offset)"""
    SC.view_layers[0].update()
    M = a['root'].matrix_world
    T = M @ Vector((0, 0, 2))
    tq = Quaternion((0, 0, 1), AIM_YAW)
    sR, sL = (a['arms'][k].matrix_world.translation.copy() for k in 'RL')
    hR, hL = M @ GRIP, M @ (GRIP + BARREL * 1.65 * 1.05)       # where the hands rest (place_rifle)
    lR, lL = (hR - sR).length, (hL - sL).length                # and so how far each arm reaches
    sR2, sL2 = T + tq @ (sR - T), T + tq @ (sL - T)             # shoulders once the torso turns
    D = Vector((0.0, -1.0, -0.03)).normalized()                 # the barrel: straight ahead
    best = None
    for i in range(15):
        for j in range(14):
            for k in range(10):
                G = sR2 + Vector((i * 0.1, -0.3 - j * 0.1, -0.7 + k * 0.1))
                if G.y > T.y - 0.75:   # keep the rifle out of the chest
                    continue
                er = ((G - sR2).length - lR) ** 2
                for m in range(14):
                    dh = 0.5 + m * 0.1
                    H = G + D * dh
                    cost = er + ((H - sL2).length - lL) ** 2 + 0.05 * max(0.0, 1.3 - dh) ** 2
                    if best is None or cost < best[0]:
                        best = (cost, G, H)
    _, G, H = best
    x = D
    z = (Vector((0, 0, 1)) - x * x.z).normalized()
    g1 = Matrix((x, z.cross(x), z)).transposed().to_quaternion()
    qG = g1 @ gun.matrix_world.to_quaternion().inverted()
    grip = gun.matrix_world.translation.copy()
    tinv = tq.inverted()
    pose = {
        'aj_torso': ((0, 0, AIM_YAW), None),
        'aj_head': (rel(Euler((0.06, 0, 0.12)).to_quaternion(), tq), None),
        'aj_armR': (rel((hR - sR).rotation_difference(G - sR2), tq), None),
        'aj_armL': (rel((hL - sL).rotation_difference(H - sL2), tq), None),
        'aj_rifle': (rel(qG, tq), tuple((tinv @ (G - T) - (grip - T)) * S)),
        'aj_legL': ((-0.2, 0, 0), None),
        'aj_legR': ((0.15, 0, 0), None),
    }
    return pose, tuple(tinv @ (-D * 0.17) * S)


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
    fire = {'aj_rifle': (None, kick), 'aj_armR': (None, kick), 'aj_armL': (None, kick),
            'aj_torso': ((-0.06, 0, 0), None), 'aj_head': ((-0.04, 0, 0), None), 'aj_flash': (None, None, 1.0)}
    settle = {'aj_rifle': (None, tuple(k * 0.4 for k in kick)), 'aj_flash': (None, None, 0.6)}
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
    global SC
    old_sc = SC
    scn = bpy.data.scenes.get('HarryAJ_Export') or bpy.data.scenes.new('HarryAJ_Export')
    for o in list(scn.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for ch in list(scn.collection.children):
        clear_coll(ch)
        bpy.data.collections.remove(ch)
    for a in [a for a in bpy.data.actions if '|harry.' in a.name or '|aj.' in a.name]:
        bpy.data.actions.remove(a)
    SC = scn
    try:
        work = coll('HAJX_work')
        stats = {}
        h = harry(work, (0, 0, 0), 0.0)                 # Harry at the origin, facing -Y (the game's +Z)
        a = aj(work, tuple(AJ_AT), 0.0)
        gun = rifle('AJ_Rifle', work, a['root'])
        place_rifle(a, gun)
        ph, phone_turn = phone(h, work)
        fl = flash(gun, work)
        aimed, kick = aim(a, gun)
        trees = []
        for t in range(1, 7):
            e = empty(f'tierroot{t}', work, (TREE_AT.x, TREE_AT.y - 0.8, 0))
            plot(f'Plot{t}', work, e, tree_mats(), t, base=False)
            trees.append((t, e, tree(t, work, e)))
        scn.view_layers[0].update()
        grip = gun.matrix_world.translation.copy()
        muzzle = gun.matrix_world @ Vector((3.6, 0, 0.55))
        flash_objs = descendants(fl)
        gun_objs = [o for o in descendants(gun) if o not in flash_objs]
        hn = rig_actor('harry', body_parts('harry', h, [('harry_phone', 'harry_armR', ph.matrix_world.translation.copy(), descendants(ph))]),
                       Vector((0, 0, 0)), scn, BUDGET['harry'])
        an = rig_actor('aj', body_parts('aj', a, [('aj_rifle', 'aj_torso', grip, gun_objs),
                                                  ('aj_flash', 'aj_rifle', fl.matrix_world.translation.copy(), flash_objs)]),
                       AJ_AT.copy(), scn, BUDGET['aj'])
        hide_at_rest(hn['harry_phone'])
        hide_at_rest(an['aj_flash'])
        marker('aj_muzzle', an['aj_rifle'], muzzle, grip, 1.0, scn)
        for t, e, slots in trees:
            tn = merge(f'tree{t}', descendants(e), TREE_AT.copy(), scn, BUDGET[f'tree{t}'])
            for i, (x, y, z, sz) in enumerate(slots):
                marker(f'tree{t}_fruit{i}', tn, e.matrix_world @ Vector((x, y, z)), TREE_AT, 0.5 * sz * S, scn)
            stats[tn.name] = (tri_count([tn]), len(slots))
        stats['harry'] = (tri_count(list(hn.values())), len(hn))
        stats['aj'] = (tri_count(list(an.values())), len(an))
        clear_coll(work)
        bpy.data.collections.remove(work)
        harry_clips(hn, phone_turn)
        aj_clips(an, aimed, kick)
        stats['bytes'] = export_glb(path, scn)
        return stats
    finally:
        SC = old_sc
