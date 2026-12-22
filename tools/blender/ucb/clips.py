"""Keyed clips on the MPFB game_engine rig, built on anim.solve().

Armature space: forward -Y, left +X, up +Z; the soles rest at z = ground (about -0.021: the rig object is lifted by
that much so they stand on the turf). A clip is a function t -> controls; bake_clip() samples it at 30 fps, solves
the full-body IK, captures each pose and bakes one action. Controls are those of anim.solve() plus:
  hand_l_F / hand_l_D (finger and back-of-hand directions, combined into hand_l_frame),
  fingers_l (curl of all four fingers) with per-finger overrides index_l, middle_l, ring_l, pinky_l (a number, or a
  triple: each joint's own angle),
  thumb_l (curl triple), thumbopp_l (the thumb swung in front of the palm first, radians), thumbover_l (a finger name:
  the thumb's tip laid over the middle of that finger's second segment, a fist's thumb; then only thumb_l's first
  value is used, for the thumb's base).
Track() interpolates named key lists with monotone cubics (anim.Curve), so planted feet stay planted."""
import math
import bpy
from mathutils import Vector, Quaternion
from . import anim as AN
from . import pose as PO

FPS = 30
UP = Vector((0.0, 0.0, 1.0))
FINGERS = ("index", "middle", "ring", "pinky")


def V(*a):
    return Vector(a)


class Body:
    """Rest measurements of a rig (armature space)."""

    def __init__(self, rig):
        B = rig.data.bones
        self.rig = rig
        self.ground = -rig.location.z
        self.pel = B["pelvis"].head_local.copy()
        self.ank = {s: B[f"foot_{s}"].head_local.copy() for s in "lr"}
        self.ANK = self.ank["l"].z
        self.ball = {s: B[f"ball_{s}"].head_local.copy() for s in "lr"}
        self.hip = {s: B[f"thigh_{s}"].head_local.copy() for s in "lr"}
        self.sh = {s: B[f"upperarm_{s}"].head_local.copy() for s in "lr"}
        self.arm = B["upperarm_l"].length + B["lowerarm_l"].length
        self.leg = B["thigh_l"].length + B["calf_l"].length
        self.neck = B["neck_01"].head_local.copy()
        self.head = B["head"].head_local.copy()
        self.sgn = {"l": 1.0, "r": -1.0}

    def side_hand(self, s, drop=0.0, fwd=0.0):
        """Relaxed hand hanging beside the thigh (wrist position)."""
        g = self.sgn[s]
        return V(g * (self.sh[s].x * g + 0.055), self.sh[s].y - 0.03 - fwd, self.sh[s].z - self.arm * 0.97 - drop)


class Track:
    """Named control curves: Track(pelvis=[(t, (x, y, z)), ...], spine_rot=[...]). Calling it gives a dict."""

    def __init__(self, **keys):
        self.c = {k: AN.Curve(v) for k, v in keys.items()}

    def __call__(self, t):
        return {k: c(t) for k, c in self.c.items()}

    def merge(self, other):
        self.c.update(other.c)
        return self


def curl(rig, s, amounts, thumb, opp=0.0, over=None):
    """Per-finger curl (radians at the first joint; the second and third joints follow at 1.15 and 0.85).
    Each finger hinges about one fixed axis (taken before it bends), so deep curls close into a fist instead of
    flipping direction once a segment passes the palm. opp first swings the thumb about the hand's long axis, in
    front of the palm (the umpire's fist round his raised finger: the thumb over the fingers, not sticking out)."""
    _H, F, _Lh, D = PO.posed_hand_frame(rig, s)
    for fg in FINGERS:
        base = amounts.get(fg, 0.0)
        # a number: the first joint, the others following; or each joint's own (a hooked finger: Bowden's)
        per = tuple(base) if isinstance(base, (tuple, list)) else (base, base * 1.15, base * 0.85)
        p1 = rig.pose.bones[f"{fg}_01_{s}"]
        axis = D.cross((p1.tail - p1.head).normalized()).normalized()
        for k, amt in zip((1, 2, 3), per):
            PO.rotate_world(rig, f"{fg}_0{k}_{s}", Quaternion(axis, amt))
    p1 = rig.pose.bones[f"thumb_01_{s}"]
    if opp:
        d = p1.tail - p1.head
        q = Quaternion(F, opp)
        if (q @ d).dot(-D) < d.dot(-D):   # whichever way round takes it to the palm's side
            q = Quaternion(F, -opp)
        PO.rotate_world(rig, f"thumb_01_{s}", q)
    axis = D.cross((p1.tail - p1.head).normalized()).normalized()
    if over:
        # a fist's thumb: the base as asked, then the tip laid on the curled finger's middle segment, just in front of it
        PO.rotate_world(rig, f"thumb_01_{s}", Quaternion(axis, thumb[0]))
        m = rig.pose.bones[f"{over}_02_{s}"]
        tgt = (m.head + m.tail) * 0.5 - D * 0.013
        PO.two_bone_ik(rig, f"thumb_02_{s}", f"thumb_03_{s}", tgt, -D + F * 0.3)
        return
    for k, amt in zip((1, 2, 3), thumb):
        PO.rotate_world(rig, f"thumb_0{k}_{s}", Quaternion(axis, amt))


def solve(rig, c):
    """anim.solve() with the extra controls described in the module docstring."""
    c = dict(c)
    for s in "lr":
        if f"hand_{s}_F" in c:
            c[f"hand_{s}_frame"] = (Vector(c.pop(f"hand_{s}_F")), Vector(c.pop(f"hand_{s}_D")))
        for k in ("pelvis", f"hand_{s}", f"foot_{s}", f"elbow_{s}", f"knee_{s}", "look"):
            if k in c and not isinstance(c[k], Vector) and c[k] is not None:
                c[k] = Vector(c[k])
    fingers = {}
    for s in "lr":
        if f"fingers_{s}" in c:
            base = c.pop(f"fingers_{s}")
            fingers[s] = ({fg: c.pop(f"{fg}_{s}", base) for fg in FINGERS}, tuple(c.pop(f"thumb_{s}", (0.3, 0.45, 0.35))),
                          c.pop(f"thumbopp_{s}", 0.0), c.pop(f"thumbover_{s}", "") or None)
        c.pop(f"thumbopp_{s}", None)
        c.pop(f"thumbover_{s}", None)
    rolls = {s: c.pop(f"foot_{s}_roll") for s in "lr" if f"foot_{s}_roll" in c}
    err = AN.solve(rig, c)
    for s, roll in rolls.items():
        # roll the whole foot about the forward axis (a foot lying on its side in a dive); yaw/pitch as usual
        q = Quaternion(Vector((0.0, 1.0, 0.0)), math.radians(roll)) @ AN.foot_quat(c.get(f"foot_{s}_yaw", 0.0),
                                                                              c.get(f"foot_{s}_pitch", 0.0))[0]
        B = rig.data.bones
        AN.set_foot_world(rig, s, rig.pose.bones[f"calf_{s}"].tail.copy(),
                          q @ B[f"foot_{s}"].matrix_local.to_quaternion(), q @ B[f"ball_{s}"].matrix_local.to_quaternion())
    for s, (am, th, opp, over) in fingers.items():
        curl(rig, s, am, th, opp, over)
    return err


def mirror(c):
    """The same controls for the mirror-image move (left <-> right): x is negated, sides swap, yaws and rolls flip."""
    import re
    out = {}
    for k, v in c.items():
        k2 = re.sub(r"_(l|r)(?=$|_)", lambda m: "_r" if m.group(1) == "l" else "_l", k)
        if k in ("pelvis_rot", "spine_rot"):
            v = (-v[0], v[1], -v[2])
        elif k.endswith("_yaw") or k.endswith("_roll"):
            v = -v
        elif k.startswith(("thumb_", "index_", "middle_", "ring_", "pinky_")):
            pass
        elif isinstance(v, Vector) or (isinstance(v, tuple) and len(v) == 3):
            v = type(v)((-v[0], v[1], v[2])) if isinstance(v, tuple) else Vector((-v.x, v.y, v.z))
        out[k2] = v
    return out


def bake_clip(rig, name, fn, dur, loop=False, report=True):
    """Sample fn(t) -> controls at FPS over [0, dur], solve and bake an action named `name`."""
    n = int(round(dur * FPS)) + 1
    poses, worst = [], {}
    for i in range(n):
        t = i / FPS
        err = solve(rig, fn(t))
        for k, v in err.items():
            if v > worst.get(k, (0.0, 0.0))[0]:
                worst[k] = (v, t)
        poses.append(AN.capture(rig))
    if loop:
        poses[-1] = poses[0]
    act = AN.bake(rig, name, poses)
    if report:
        bad = {k: (round(v, 3), round(t, 2)) for k, (v, t) in worst.items() if v > 0.004}
        print(f"CLIP {name}: {n} frames, {dur:.2f}s{' loop' if loop else ''}; IK misses > 4 mm: {bad or 'none'}")
    return act


def open_role(root, role):
    """Open art/<role>.blend; returns (rig, meshes, Body). Meshes are hidden while solving (no skinning per pose)."""
    import os
    bpy.ops.wm.open_mainfile(filepath=os.path.join(root, "art", f"{role}.blend"))
    sc = bpy.context.scene
    sc.render.fps = FPS
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig]
    if rig.animation_data:
        rig.animation_data.action = None
    for p in rig.pose.bones:
        p.rotation_mode = "QUATERNION"
    for m in meshes:
        m.hide_viewport = True
    return rig, meshes, Body(rig)


def lerp(a, b, k):
    k = max(0.0, min(1.0, k))
    if isinstance(a, (int, float)):
        return a + (b - a) * k
    return Vector(a).lerp(Vector(b), k)


def ease(t, t0, t1):
    return AN.smooth01((t - t0) / (t1 - t0)) if t1 > t0 else (1.0 if t >= t1 else 0.0)


def replant(rig, b, s):
    """Keep a posed foot out of the turf: lift the ankle (IK) until the lowest of heel and ball is on it."""
    P = rig.pose.bones
    ank = P[f"foot_{s}"].head.copy()
    ball = P[f"ball_{s}"].head.copy()
    low = min(ank.z - (b.ank[s].z - b.ground), ball.z - (b.ball[s].z - b.ground))
    if low < b.ground:
        tgt = ank + Vector((0.0, 0.0, b.ground - low))
        Wf = P[f"foot_{s}"].matrix.to_quaternion()
        Wb = P[f"ball_{s}"].matrix.to_quaternion()
        knee_dir = (P[f"calf_{s}"].head - (P[f"thigh_{s}"].head + ank) * 0.5).normalized()
        PO.two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", tgt, knee_dir)
        AN.set_foot_world(rig, s, P[f"calf_{s}"].tail.copy(), Wf, Wb)


def pelvis_bob(RT, src, n=40):
    """Mean, min and max pelvis height of a retargeted source cycle."""
    f0, f1 = (float(x) for x in RT.use(src).frame_range)
    zs = [RT.sample(f0 + (f1 - f0) * i / n)["pelvis"].z for i in range(n)]
    return sum(zs) / n, min(zs), max(zs)


def sample_damped(rig, RT, frame, z_mean, damp=1.0, z_shift=0.0, fwd=0.0):
    """Pose the rig from a retargeted source frame with the pelvis's vertical bob scaled by `damp` around z_mean, the
    body lowered by z_shift and moved fwd metres forward (-Y). The legs keep the source's footfalls by IK, so the feet
    plant and lift exactly as in the source."""
    P = rig.pose.bones
    pz = RT.sample(frame)
    AN.apply_pose(rig, pz)
    feet = {}
    for s in "lr":
        ank = P[f"foot_{s}"].head.copy()
        feet[s] = (ank, P[f"foot_{s}"].matrix.to_quaternion(), P[f"ball_{s}"].matrix.to_quaternion(),
                   (P[f"calf_{s}"].head - (P[f"thigh_{s}"].head + ank) * 0.5).normalized())
    z = pz["pelvis"].z
    pz["pelvis"] = pz["pelvis"] + Vector((0.0, -fwd, (z_mean + (z - z_mean) * damp) - z - z_shift))
    AN.apply_pose(rig, pz)
    for s in "lr":
        ank, Wf, Wb, kd = feet[s]
        PO.two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", ank + Vector((0.0, -fwd, 0.0)), kd)
        AN.set_foot_world(rig, s, P[f"calf_{s}"].tail.copy(), Wf, Wb)
    return pz
