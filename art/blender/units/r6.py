# The Roblox R6 body every unit character is built on, and the tools to pose it for clips. Run by run.py after
# lib.py and rig.py, into the same namespace.
#
# Body space (a body's root empty carries its place, facing and size): Z up, facing -Y; legs 1x1x2 at x = +-0.5
# from the hips (z = 2), torso 2x1x2 centred at z = 3, arms at x = +-1.5 hanging from the shoulders (z = 3.5),
# head pivot at z = 4. The character's right is -X.
#
#   body(...)              the body, dressed from a palette; returns its parts for posing and rig_actor
#   body_parts(actor, b)   those parts as rig_actor wants them (torso, head, arms, legs + any extra props)
#   aim_arm(arm, target)   point an arm at a point (modelling a pose)
#   hand_prop(...)         a prop modelled in a hand as it is held in a clip, carried back to the arm's rest pose
#   hold_low_ready(...)    a long gun carried at the chest, both hands on it (the rest pose of a gunner)
#   two_hand_aim(...)      that gunner's aiming pose as clip keys, and the recoil kick
#   muzzle_flash(...)      a star of light at a muzzle (rig it as a prop, hide_at_rest, show it in `shot`)
#   shot(...)              the poses of one shot: fire (kick + flash) and settle


def blobs(name, items, c, m, parent=None, seg=10, rings=7):
    if EXPORT:
        seg, rings = 7, 5
    bm = bmesh.new()
    for ctr, r in items:
        rr = (r, r, r) if isinstance(r, (int, float)) else r
        g = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
        for v in g['verts']:
            v.co = Vector(ctr) + Vector((v.co.x * rr[0], v.co.y * rr[1], v.co.z * rr[2]))
    return _finish(bm, name, c, m, (0, 0, 0), parent)


def body(name, c, P, loc, yaw, scale, head_scale=1.0):
    """the Roblox-style body; returns its parts. Head space: head centre (0, 0, 0.68), face at y = -0.65"""
    root = empty(name, c, loc, rot=(0, 0, yaw), scale=scale)
    root.empty_display_size = 1.5
    torso = rbox(name + '_torso', (2.04, 1.04, 2.0), (0, 0, 0), 0.12, c, P['top'], loc=(0, 0, 3), parent=root, cuts=4)
    head = empty(name + '_head', c, (0, 0, 4), parent=root, scale=head_scale)
    rbox(name + '_headmesh', (1.3, 1.3, 1.3), (0, 0, 0.68), 0.3, c, P['skin'], parent=head, cuts=6)
    arms = {}
    for side, x in (('R', -1.5), ('L', 1.5)):
        a = empty(name + '_arm' + side, c, (x, 0, 3.5), parent=root)
        rbox(name + '_sleeve' + side, (1.0, 1.0, 1.6), (0, 0, -0.3), 0.12, c, P['sleeve'], parent=a)
        rbox(name + '_cuff' + side, (1.06, 1.06, 0.18), (0, 0, -1.03), 0.07, c, P['cuff'], parent=a)
        rbox(name + '_hand' + side, (0.92, 0.92, 0.44), (0, 0, -1.28), 0.14, c, P['skin'], parent=a)
        arms[side] = a
    legs = {}
    for side, x in (('R', -0.5), ('L', 0.5)):
        l = empty(name + '_leg' + side, c, (x, 0, 2), parent=root)
        rbox(name + '_pants' + side, (0.98, 0.98, 1.75), (0, 0, -0.85), 0.1, c, P['pants'], parent=l)
        rbox(name + '_shoe' + side, (1.04, 1.22, 0.4), (0, -0.1, -1.76), 0.14, c, P['shoe'], parent=l)
        rbox(name + '_sole' + side, (1.08, 1.28, 0.14), (0, -0.1, -1.93), 0.05, c, P['sole'], parent=l)
        legs[side] = l
    return {'root': root, 'torso': torso, 'head': head, 'arms': arms, 'legs': legs}


def eyes(name, c, head, iris, w=0.2, h=0.27, z=0.64, brow_tilt=0.0, lid_tilt=0.0):
    k = M()
    for s in (-1, 1):
        x = 0.24 * s
        rbox(f'{name}_eye{s}', (w, 0.04, h), (x, -0.655, z), 0.07, c, k['black'], parent=head)
        rbox(f'{name}_iris{s}', (w * 0.7, 0.04, h * 0.55), (x, -0.668, z - h * 0.16), 0.05, c, iris, parent=head)
        rbox(f'{name}_shine{s}', (0.06, 0.03, 0.065), (x - 0.04 * s, -0.69, z + h * 0.2), 0.02, c, k['eye_white'], parent=head)
        rbox(f'{name}_lid{s}', (w + 0.08, 0.05, 0.055), (x, -0.672, z + h / 2), 0.02, c, k['black'], rot=(0, lid_tilt * s, 0), parent=head)
        rbox(f'{name}_brow{s}', (0.22, 0.04, 0.05), (x + 0.01 * s, -0.66, z + h / 2 + 0.13), 0.02, c, k['black'], rot=(0, brow_tilt * s, 0), parent=head)


def aim_arm(arm, target, reach=1.28, stretch=1.3):
    """point an arm (it hangs along -Z from its shoulder) at a point, stretching it a little if it falls short"""
    v = Vector(target) - arm.location
    arm.rotation_mode = 'QUATERNION'
    arm.rotation_quaternion = v.to_track_quat('-Z', 'Y')
    arm.scale = (1, 1, max(1.0, min(stretch, v.length / reach)))


def body_parts(actor, b, extra=()):
    """the R6 parts of a body() result for rig_actor, pivots in world space; extra: more (part, parent, pivot,
    objects), e.g. a held prop"""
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


def rel(q, parent_q):
    """a world-space turn as the key of a node whose parent is turned by parent_q"""
    return tuple((parent_q.inverted() @ q).to_euler('XYZ'))


def hand_prop(b, side, hand, prop):
    """A prop held in one hand in some clip (a phone, a cup): model it under the empty `prop` where it is held
    with the arm reaching for `hand` (body space). This carries it back to where it sits with the arm at rest, so
    it can be rigged as a child of the arm (and hidden at rest). Returns the arm's turn to hold it (its clip key:
    tuple(turn.to_euler('XYZ')))."""
    SC.view_layers[0].update()
    arm = b['arms'][side]
    s = arm.matrix_world.translation.copy()
    target = b['root'].matrix_world @ Vector(hand)
    q = (arm.matrix_world.to_3x3() @ Vector((0, 0, -1))).rotation_difference(target - s)
    SC.view_layers[0].update()   # prop.matrix_world is stale until then
    prop.matrix_world = Matrix.Translation(s) @ q.inverted().to_matrix().to_4x4() @ Matrix.Translation(-s) @ prop.matrix_world
    return q


# low ready: grip in the right hand by the chest, barrel down and away to his left, left hand under the handguard
LOW_GRIP = Vector((-0.8, -1.05, 3.05))
LOW_BARREL = Vector((1.0, -0.12, -0.42)).normalized()


def hold_low_ready(b, gun, s=1.05, grip=LOW_GRIP, barrel=LOW_BARREL, off_hand=1.65):
    """Pose a body carrying a long gun at the chest. The gun is modelled along its +X (grip at its origin, `s` its
    scale); off_hand is how far along the barrel the left hand holds it. Returns (grip, off-hand point) in body
    space, which two_hand_aim needs."""
    oh = grip + barrel * off_hand * s
    aim_arm(b['arms']['R'], grip)
    aim_arm(b['arms']['L'], oh)
    x = barrel
    z = (Vector((0, 0, 1)) - x * x.z).normalized()
    m = Matrix((x, z.cross(x), z)).transposed().to_4x4()
    gun.matrix_basis = Matrix.Translation(grip) @ m @ Matrix.Scale(s, 4)
    return grip, oh


def two_hand_aim(actor, b, gun, hands, prop=None, yaw=-0.5, ahead=(0.0, -1.0, -0.03), head=(0.06, 0, 0.12), kick=0.17):
    """A gunner aiming straight ahead: bladed (torso turned `yaw`, left shoulder forward), gun at the shoulder,
    both hands on it, the arms reaching as far as they do at rest (`hands` from hold_low_ready). Returns
    ({node: (rot, loc)} for poses(), the recoil kick as a torso-space offset for shot())."""
    SC.view_layers[0].update()
    prop = prop or f'{actor}_rifle'
    M = b['root'].matrix_world
    T = M @ Vector((0, 0, 2))
    tq = Quaternion((0, 0, 1), yaw)
    sR, sL = (b['arms'][k].matrix_world.translation.copy() for k in 'RL')
    hR, hL = (M @ h for h in hands)
    lR, lL = (hR - sR).length, (hL - sL).length               # how far each arm reaches
    sR2, sL2 = T + tq @ (sR - T), T + tq @ (sL - T)            # shoulders once the torso turns
    D = Vector(ahead).normalized()
    best = None
    # where the grip goes: the arms keep their reach, the off hand as far up the barrel as it gets
    for i in range(15):
        for j in range(14):
            for k in range(10):
                G = sR2 + Vector((i * 0.1, -0.3 - j * 0.1, -0.7 + k * 0.1))
                if G.y > T.y - 0.75:   # keep the gun out of the chest
                    continue
                er = ((G - sR2).length - lR) ** 2
                for m in range(14):
                    dh = 0.5 + m * 0.1
                    H = G + D * dh
                    cost = er + ((H - sL2).length - lL) ** 2 + 0.05 * max(0.0, 1.3 - dh) ** 2
                    if best is None or cost < best[0]:
                        best = (cost, G, H)
    _, G, H = best
    z = (Vector((0, 0, 1)) - D * D.z).normalized()
    g1 = Matrix((D, z.cross(D), z)).transposed().to_quaternion()
    qG = g1 @ gun.matrix_world.to_quaternion().inverted()
    grip = gun.matrix_world.translation.copy()
    tinv = tq.inverted()
    pose = {
        f'{actor}_torso': ((0, 0, yaw), None),
        f'{actor}_head': (rel(Euler(head).to_quaternion(), tq), None),
        f'{actor}_armR': (rel((hR - sR).rotation_difference(G - sR2), tq), None),
        f'{actor}_armL': (rel((hL - sL).rotation_difference(H - sL2), tq), None),
        prop: (rel(qG, tq), tuple((tinv @ (G - T) - (grip - T)) * S)),
        f'{actor}_legL': ((-0.2, 0, 0), None),
        f'{actor}_legR': ((0.15, 0, 0), None),
    }
    return pose, tuple(tinv @ (-D * kick) * S)


def muzzle_flash(name, c, parent, at, size=1.0):
    """a star of light at a gun's muzzle (`at`, in the gun's space; the barrel is the gun's +X)"""
    fl = empty(name, c, at, parent=parent, scale=size)
    hot = mat('flash', (1.0, 0.86, 0.4), emit=8.0, emit_col=(1.0, 0.72, 0.25))
    core = mat('flash_core', (1.0, 0.97, 0.85), emit=10.0)
    rbox(name + 'Long', (1.1, 0.26, 0.26), (0.1, 0, 0), 0.1, c, hot, parent=fl)
    rbox(name + 'Up', (0.3, 0.16, 0.9), (0, 0, 0), 0.07, c, hot, rot=(0.785, 0, 0), parent=fl)
    rbox(name + 'Side', (0.3, 0.16, 0.9), (0, 0, 0), 0.07, c, hot, rot=(-0.785, 0, 0), parent=fl)
    rbox(name + 'Core', (0.42, 0.42, 0.42), (-0.05, 0, 0), 0.18, c, core, parent=fl)
    return fl


def shot(actor, kick, prop=None, flash=None):
    """one shot's poses, to add (plus) onto an aiming pose: fire (gun and arms kicked back, flash on) for a frame,
    then settle (flash fading)"""
    prop, flash = prop or f'{actor}_rifle', flash or f'{actor}_flash'
    fire = {prop: (None, kick), f'{actor}_armR': (None, kick), f'{actor}_armL': (None, kick),
            f'{actor}_torso': ((-0.06, 0, 0), None), f'{actor}_head': ((-0.04, 0, 0), None), flash: (None, None, 1.0)}
    settle = {prop: (None, tuple(k * 0.4 for k in kick)), flash: (None, None, 0.6)}
    return fire, settle
