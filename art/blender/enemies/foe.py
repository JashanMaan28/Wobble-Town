# The kit for Wobble Defense's enemy models (src/client/games/defense/content/enemies/). Run by ../units/run.py
# (-- enemies/<folder>) after the units' shared modules (lib.py, rig.py, r6.py, hero.py, stage.py), into the same
# namespace, so an enemy is modelled, rigged and exported exactly like a unit:
#
#   chars.py    <id>(c) -> Foe: the enemy, modelled into its parts (see Foe), and <id>_clips(F, nodes): its clips
#   export.py   OUT = '<id>.glb'; def export_unit(path): return export_foe(path, <id>, <id>_clips, budget)
#               (or OUTS = {file: export function} for several enemies built alike, as imps/ does)
#   build.py    def preview(): preview_foe(<id>, ...)
#
# Enemies are modelled in the file's own units (S = 1), at the size the game drew the boxes before its scale: a
# grunt is about 2.6 tall, a boss's L.scale and the game's 1.4 (1.5 for bosses) still apply on top. Z up, facing
# -Y (the game's +Z); the character's right is -X. Everything is modelled in place in world space: a part is a
# collection with a pivot, and rig_actor merges each into one node turning about its pivot.
#
# Nodes: <id> (the actor; the game turns it along the path) and <id>_<part> under it. Clips (anim.ts plays them):
#   walk    loops while it walks (flyers: hovers); the game pauses it while the enemy is frozen or stunned
#   fly     bosses that take flight: loops instead of walk while it flies
#   roar    bosses: once, when it enters a new phase
S = 1.0
FOE_TAU = 2 * math.pi
_FOE_N = [0]


def hx(h):
    """'#rrggbb' -> an sRGB tuple, as mat() takes it"""
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def tone(col, k):
    """a colour lighter (k > 1) or darker (k < 1)"""
    return tuple(max(0.0, min(1.0, x * k)) for x in col)


def blend(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


class Foe:
    """An enemy being modelled: `part(key, parent, pivot)` makes a part (a collection to model into) turning about
    `pivot`; parent is another part's key, or None for one hanging off the actor itself. Keep parents before
    children. `at` holds named points the clips or the look need (a hand, the head's centre)."""

    def __init__(self, A, c):
        self.A, self.c = A, c
        self.parts = {}
        self.at = {}

    def part(self, key, parent=None, pivot=(0, 0, 0)):
        _FOE_N[0] += 1
        pc = coll(f'{self.c.name}_{key}{_FOE_N[0]}', self.c)
        self.parts[key] = (parent, Vector(pivot), pc)
        return pc

    def __getitem__(self, key):
        return self.parts[key][2]

    def has(self, key):
        return key in self.parts

    def node(self, key):
        return f'{self.A}_{key}'

    def rig(self, scn, budget):
        parts = [(self.node(k), self.node(par) if par else None, piv, list(pc.all_objects))
                 for k, (par, piv, pc) in self.parts.items()]
        return rig_actor(self.A, parts, Vector((0, 0, 0)), scn, budget)


# ---------------------------------------------------------------- features

def foe_eyes(n, pc, at, gap, w, h, iris=None, glow=None, angry=0.35, brow=None, lid=True, y=None):
    """two eyes on a face whose front is the plane y (at: the point between the eyes, on the face). iris: an iris
    material (round anime eyes); glow: one glowing material instead (a visor, a spirit). brow: a material for
    slanted brows (angry > 0 turns their inner ends down)"""
    k = M()
    at = Vector(at)
    fy = at.y if y is None else y
    out = []
    for s in (-1, 1):
        x = at.x + gap * s
        if glow:
            out.append(rbox(f'{n}_eye{s}', (w, 0.05, h), (x, fy - 0.01, at.z), min(w, h) * 0.35, pc, glow, cuts=1))
            continue
        out.append(rbox(f'{n}_eye{s}', (w, 0.05, h), (x, fy - 0.01, at.z), min(w, h) * 0.35, pc, k['black'], cuts=1))
        if iris:
            out.append(rbox(f'{n}_iris{s}', (w * 0.62, 0.05, h * 0.5), (x, fy - 0.025, at.z - h * 0.16), min(w, h) * 0.2, pc, iris, cuts=1))
        out.append(rbox(f'{n}_shine{s}', (w * 0.3, 0.04, h * 0.24), (x - w * 0.16 * s, fy - 0.04, at.z + h * 0.2), 0.02, pc, k['eye_white'], cuts=1))
        if lid:
            out.append(rbox(f'{n}_lid{s}', (w * 1.15, 0.06, h * 0.16), (x, fy - 0.03, at.z + h * 0.45), 0.02, pc, k['black'],
                            rot=(0, angry * 0.6 * s, 0), cuts=1))
    if brow:
        for s in (-1, 1):
            x = at.x + gap * s
            out.append(rbox(f'{n}_brow{s}', (w * 1.2, 0.07, h * 0.2), (x, fy - 0.03, at.z + h * 0.78), 0.03, pc, brow, rot=(0, angry * s, 0), cuts=1))
    return out


def foe_mouth(n, pc, at, w, h, fangs=0, upper=0, teeth=None, y=None):
    """a mouth on the face plane: a dark slot, with `fangs` pointing up from the lower lip and `upper` pointing
    down from the upper one"""
    k = M()
    at = Vector(at)
    fy = at.y if y is None else y
    out = [rbox(n + '_mouth', (w, 0.05, h), (at.x, fy - 0.01, at.z), min(w, h) * 0.45, pc, k['mouth'], cuts=1)]
    t = teeth or k['teeth']
    for count, up, x0 in ((fangs, True, 0.9), (upper, False, 0.5)):
        for i in range(count):
            x = at.x + (i - (count - 1) / 2) * (w / max(1, count)) * x0
            base = (x, fy - 0.035, at.z - h * 0.5 if up else at.z + h * 0.5)
            out.append(lock(f'{n}_fang{i}{up}', base, (0, 0, 1 if up else -1), h * 0.75, min(0.07, w * 0.12), pc, t, None, seg=6))
    return out


def horn(n, pc, base, d, length, r, m, bend=0.0, segs=3):
    """a curved horn: `segs` cones from base along d, bending upward by `bend` a segment"""
    out = []
    p, v = Vector(base), Vector(d).normalized()
    for i in range(segs):
        seg = length / segs
        r0 = r * (1 - i / segs)
        r1 = r * (1 - (i + 1) / segs) + 0.01
        out.append(cyl(f'{n}{i}', tuple(p + v * seg / 2), r0, r1, seg * 1.05, pc, m, rot=tuple(v.to_track_quat('Z', 'Y').to_euler('XYZ')), seg=8))
        p = p + v * seg
        v = (v + Vector((0, 0, bend))).normalized()
    return out


# ---------------------------------------------------------------- a humanoid

def pose_part(F, key, rot):
    """turn what is modelled so far in a part about its pivot (an arm held forward): its rest pose. Returns the turn
    as a matrix, for carrying points (a hand) along"""
    _, piv, pc = F.parts[key]
    T = Matrix.Translation(piv) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Translation(-piv)
    for o in pc.all_objects:
        if o.type == 'MESH':
            o.data.transform(T)
    return T


def hum(F, P, k=1.0, leg=0.8, tw=1.0, td=0.6, th=0.85, hd=0.95, aw=0.3, al=0.78, lw=0.4, gap=0.24, r=0.1, head_r=0.22,
        shoes=True, hand=0.55, pose=None):
    """an R6-style chibi body (the units' body, smaller and with a bigger head), `k` times the size of a 2.6-tall
    grunt. P: materials top, pants, skin (head and hands), shoe, and optional sleeve, hand, head. Parts: torso (pivot
    at the waist) with head (neck) and armR / armL (shoulders); legR / legL (hips). Points in F.at: hc (head
    centre), hs (half the head), face (the face's centre, on its front), hand_R / hand_L, sh (shoulder height),
    hip, neck, top (the top of the head). pose: {'R' or 'L': euler} arms held away from hanging (their rest pose)"""
    A = F.A
    hand_r = hand
    hip = leg * k
    t = F.part('torso', None, (0, 0, hip))
    rbox(A + '_chest', (tw * k, td * k, th * k), (0, 0, hip + th * k / 2), r * k, t, P['top'])
    neck = hip + th * k
    h = F.part('head', 'torso', (0, 0, neck))
    hc = Vector((0, 0, neck + hd * k / 2 - 0.02 * k))
    rbox(A + '_headmesh', (hd * k, hd * k * 0.96, hd * k), tuple(hc), head_r * k, h, P.get('head', P['skin']))
    sh = neck - 0.12 * k
    for side, s in (('R', -1), ('L', 1)):
        x = s * (tw / 2 + aw / 2 + 0.03) * k
        a = F.part('arm' + side, 'torso', (x, 0, sh))
        rbox(f'{A}_sleeve{side}', (aw * k, aw * k * 1.05, al * k * 0.8), (x, 0, sh - al * k * 0.4 + aw * k * 0.3), r * 0.9 * k, a, P.get('sleeve', P['top']))
        hand = Vector((x, -0.02 * k, sh - al * k + aw * k * 0.35))
        ell(f'{A}_hand{side}', tuple(hand), (aw * hand_r * k,) * 3, a, P.get('hand', P['skin']), seg=10, rings=7)
        if pose and side in pose:
            hand = pose_part(F, 'arm' + side, pose[side]) @ hand
        F.at['hand_' + side] = hand
    for side, s in (('R', -1), ('L', 1)):
        x = s * gap * k
        l = F.part('leg' + side, None, (x, 0, hip))
        rbox(f'{A}_pants{side}', (lw * k, lw * 1.05 * k, hip - 0.12 * k), (x, 0, (hip + 0.12 * k) / 2), r * 0.8 * k, l, P['pants'])
        if shoes:
            rbox(f'{A}_shoe{side}', (lw * 1.1 * k, lw * 1.4 * k, 0.2 * k), (x, -0.07 * k, 0.1 * k), 0.07 * k, l, P['shoe'])
    F.at.update(hc=hc, hs=hd * k / 2, face=Vector((0, hc.y - hd * k * 0.48, hc.z - 0.05 * k)), sh=sh, hip=hip, neck=neck,
                top=hc.z + hd * k / 2, tw=tw * k, td=td * k, k=k)
    return F


def held(F, side, n, objs_fn):
    """a prop in a hand, modelled by objs_fn(part collection, hand point) into that arm's part"""
    return objs_fn(F['arm' + side], F.at['hand_' + side])


# ---------------------------------------------------------------- clips

def _only(F, pose):
    """drop keys for parts this enemy doesn't have"""
    return {k: v for k, v in pose.items() if k == F.A or k.startswith(F.A + '_') and F.has(k[len(F.A) + 1:])}


def walk_clip(F, n, period=0.8, stride=0.45, arms=0.45, bob=0.08, sway=0.05, lean=0.0, extra=None, name='walk', steps=8,
              legs=('legL', 'legR'), arm_keys=('armL', 'armR'), base=None):
    """a walk (or run) cycle: legs swing opposite, each arm with the opposite leg, the body bobs at each step and
    twists a little. extra(phase) adds keys (a tail, a cape); base: a pose held under it all (a weapon arm raised)"""
    A = F.A
    frames = []
    for i in range(steps + 1):
        ph = FOE_TAU * i / steps
        s = math.sin(ph)
        p = {
            F.node(legs[0]): ((-stride * s, 0, 0), None), F.node(legs[1]): ((stride * s, 0, 0), None),
            F.node(arm_keys[0]): ((arms * s, 0, 0), None), F.node(arm_keys[1]): ((-arms * s, 0, 0), None),
            F.node('torso'): ((lean, 0, sway * s), None),
            A: (None, (0, 0, bob * (1 + math.cos(2 * ph)) / 2)),
        }
        if base:
            p = plus(p, base)
        if extra:
            p = plus(p, extra(ph))
        frames.append((period * i / steps, _only(F, p)))
    clip(A, name, n, poses(*frames), period)


def loop_clip(F, n, name, period, fn, steps=12):
    """a loop keyed from fn(phase 0..2pi) -> pose, for anything that isn't a walk (a hover, a flap)"""
    frames = [(period * i / steps, _only(F, fn(FOE_TAU * i / steps))) for i in range(steps + 1)]
    clip(F.A, name, n, poses(*frames), period)


def spin(F, key, turns, axis=2):
    """a pose function's keys for a part spinning `turns` full turns a loop (rotors, wheels): use in loop_clip"""
    def at(ph):
        r = [0.0, 0.0, 0.0]
        r[axis] = ph * turns
        return {F.node(key): (tuple(r), None)}
    return at


def roar_clip(F, n, up=None, length=1.4):
    """a boss's roar when its phase changes: a crouch, then it rears up (arms, or `up`: a pose of its own) and
    shakes, and settles"""
    A, t, h = F.A, F.node('torso'), F.node('head')
    crouch = {t: ((0.25, 0, 0), None), h: ((0.15, 0, 0), None), A: (None, (0, 0, -0.1))}
    rear = up or {t: ((-0.3, 0, 0), None), h: ((-0.45, 0, 0), None), F.node('armR'): ((-2.4, 0.5, 0), None), F.node('armL'): ((-2.4, -0.5, 0), None)}
    shake = lambda a: plus(rear, {h: ((0, 0, a), None), t: ((0, 0, a * 0.4), None)})
    clip(A, 'roar', n, poses(
        (0, {}), (0.2, _only(F, crouch)), (0.45, _only(F, rear)), (0.6, _only(F, shake(0.18))), (0.75, _only(F, shake(-0.18))),
        (0.9, _only(F, shake(0.14))), (1.05, _only(F, rear)), (length, {})), length)


# ---------------------------------------------------------------- export and preview

def export_foe(path, build, clips, budget=2500):
    """model, rig, animate and export one enemy: build(collection) -> Foe, clips(F, nodes) keys its clips"""
    with export_scene() as (scn, work):
        F = build(work)
        scn.view_layers[0].update()
        n = F.rig(scn, budget)
        clips(F, n)
        stats = {F.A: (tri_count(list(n.values())), len(n))}
        stats['bytes'] = export_glb(path, scn)
        return stats


PREVIEW_FOE_SPACING = 5.0


def preview_foe(*builds):
    """each enemy of the folder side by side (collections <scene>_<id>), and each up close, rendered to OUTDIR"""
    cam = setup_stage()
    group = coll(SCN + '_Foes')
    clear_coll(group)
    spots = []
    x = 0.0
    for build in builds:
        c = coll(f'{SCN}_{build.__name__}', group)
        F = build(c)
        objs = [o for o in c.all_objects if o.type == 'MESH']
        SC.view_layers[0].update()
        lo = min((o.matrix_world @ Vector(v)).x for o in objs for v in o.bound_box)
        hi = max((o.matrix_world @ Vector(v)).x for o in objs for v in o.bound_box)
        top = max((o.matrix_world @ Vector(v)).z for o in objs for v in o.bound_box)
        x += -lo if spots else 0
        for o in objs:
            o.location.x += x
        spots.append((F.A, x, top))
        x += hi + 1.2
    if len(spots) > 1:
        aim(cam, (x / 2, 0, 1.5), 6 + x * 1.1, yaw=-8, pitch=8)
        render('lineup.png', (2400, 800))
    for name, cx, top in spots:
        aim(cam, (cx, 0, top * 0.5), 3.0 + top * 2.0, yaw=-30, pitch=10)
        render(f'{name}.png', (900, 900))
