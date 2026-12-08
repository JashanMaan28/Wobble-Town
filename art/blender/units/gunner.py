# Tools for an R6 body holding a long gun in both hands: its rest pose, aiming pose, recoil and muzzle flash. Run
# by run.py after r6.py, into the same namespace.
#
#   hold_low_ready(...)    a long gun carried at the chest, both hands on it (the rest pose of a gunner)
#   two_hand_aim(...)      that gunner's aiming pose as clip keys, and the recoil kick
#   muzzle_flash(...)      a star of light at a muzzle (rig it as a prop, hide_at_rest, show it in `shot`)
#   shot(...)              the poses of one shot: fire (kick + flash) and settle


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
