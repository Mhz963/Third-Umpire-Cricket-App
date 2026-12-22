"""Posing on the MPFB game_engine rig: world-space bone rotation, analytic two-bone IK, hand grip frames,
finger curls, a right-hander's batting stance, and baking a pose into an action. Assumes the rig object sits
at the origin unrotated (armature space == world space)."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
from .gloves import hand_frame


def upd():
    bpy.context.view_layer.update()


def P(rig, n):
    return rig.pose.bones[n]


def rotate_world(rig, n, q, pivot=None):
    p = rig.pose.bones[n]
    if pivot is None:
        pivot = p.head.copy()
    R = q.to_matrix().to_4x4() if isinstance(q, Quaternion) else q.to_4x4()
    p.matrix = Matrix.Translation(pivot) @ R @ Matrix.Translation(-pivot) @ p.matrix
    upd()


def translate_world(rig, n, delta):
    p = rig.pose.bones[n]
    p.matrix = Matrix.Translation(delta) @ p.matrix
    upd()


def aim(rig, n, direction):
    p = rig.pose.bones[n]
    cur = (p.tail - p.head).normalized()
    rotate_world(rig, n, cur.rotation_difference(direction.normalized()))


def two_bone_ik(rig, upper, lower, target, pole):
    S = P(rig, upper).head.copy()
    L1, L2 = P(rig, upper).length, P(rig, lower).length
    Dv = target - S
    d = max(1e-4, min(Dv.length, L1 + L2 - 1e-4))
    dn = Dv.normalized()
    a = (L1 * L1 - L2 * L2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, L1 * L1 - a * a))
    pp = (pole - dn * pole.dot(dn)).normalized()
    E = S + dn * a + pp * h
    aim(rig, upper, E - S)
    aim(rig, lower, target - P(rig, lower).head)
    return (P(rig, lower).tail - target).length


def posed_hand_frame(rig, s):
    return hand_frame(lambda n: P(rig, n).head.copy(), s)


def _frame(F, Lh, D):
    return Matrix((F, Lh, D)).transposed()


def orient_hand(rig, s, F_t, Lh_t, D_t):
    _H, F, Lh, D = posed_hand_frame(rig, s)
    R = _frame(F_t, Lh_t, D_t) @ _frame(F, Lh, D).inverted()
    rotate_world(rig, f"hand_{s}", R.to_quaternion())


def curl_fingers(rig, s, base=0.92, per=(1.0, 1.15, 0.85), thumb=(0.30, 0.45, 0.35)):
    for fg in ("index", "middle", "ring", "pinky"):
        for k, amt in zip((1, 2, 3), per):
            n = f"{fg}_0{k}_{s}"
            _H, _F, _Lh, D = posed_hand_frame(rig, s)
            p = P(rig, n)
            fd = (p.tail - p.head).normalized()
            rotate_world(rig, n, Quaternion(D.cross(fd).normalized(), base * amt))
    for k, amt in zip((1, 2, 3), thumb):
        n = f"thumb_0{k}_{s}"
        _H, F, _Lh, D = posed_hand_frame(rig, s)
        p = P(rig, n)
        fd = (p.tail - p.head).normalized()
        rotate_world(rig, n, Quaternion(D.cross(fd).normalized(), amt))


HANDLE_R = 0.0195   # the bat handle with its rubber grip
FINGER_R = 0.0165   # finger bone line to the glove's palm-side surface
THUMB_R = 0.0150


def _off_axis(p, o, u):
    d = p - o
    return (d - u * d.dot(u)).length


def _touch(rig, n, axis, o, u, R, hi=1.9, lo=-0.4):
    """Turn bone n about `axis` (through its head) until its tail is R from the line (o, u): closing (+) from where
    it is until it meets the surface, or opening (-) when it is already inside. Returns the angle."""
    p = P(rig, n)
    J, X = p.head.copy(), p.tail.copy()

    def gap(th):
        return _off_axis(J + Quaternion(axis, th) @ (X - J), o, u) - R

    g0 = gap(0.0)
    steps = [hi * i / 95 for i in range(1, 96)] if g0 > 0 else [lo * i / 20 for i in range(1, 21)]
    prev_t, prev_g, th = 0.0, g0, None
    for t in steps:
        g = gap(t)
        if (g <= 0) if g0 > 0 else (g >= 0):
            th = prev_t + (t - prev_t) * (prev_g / (prev_g - g) if prev_g != g else 0.0)
            break
        prev_t, prev_g = t, g
    if th is None:
        th = min(steps, key=lambda t: abs(gap(t))) if g0 > 0 else lo
    rotate_world(rig, n, Quaternion(axis, th))
    return th


def wrap_fingers(rig, s, o, u, handle_r=HANDLE_R, finger_r=FINGER_R, thumb_r=THUMB_R):
    """Close each finger round a handle (axis through o along u): every joint bends until the next joint lies on the
    handle's surface (bone line handle_r + finger_r from the axis), so the fingers hug the handle wherever it crosses
    the palm. The thumb comes round the other way, towards the handle."""
    u = u.normalized()
    for n in [b.name for b in rig.data.bones[f"hand_{s}"].children_recursive]:
        P(rig, n).rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
    upd()
    out = {}
    for fg in ("index", "middle", "ring", "pinky"):
        for k in (1, 2, 3):
            n = f"{fg}_0{k}_{s}"
            _H, _F, _Lh, D = posed_hand_frame(rig, s)
            p = P(rig, n)
            fd = (p.tail - p.head).normalized()
            out[n] = _touch(rig, n, D.cross(fd).normalized(), o, u, handle_r + finger_r)
    for k, hi in zip((1, 2, 3), (1.0, 1.3, 1.3)):
        n = f"thumb_0{k}_{s}"
        p = P(rig, n)
        fd = (p.tail - p.head).normalized()
        d = p.tail - o
        w = -(d - u * d.dot(u))                 # from the tail towards the axis
        ax = fd.cross(w)
        if ax.length < 1e-6:
            continue
        out[n] = _touch(rig, n, ax.normalized(), o, u, handle_r + thumb_r, hi=hi, lo=-0.45)
    return out


def head_frame(rig):
    p, b = P(rig, "head"), rig.data.bones["head"]
    R = p.matrix.to_3x3() @ b.matrix_local.to_3x3().inverted()
    return R @ Vector((0, -1, 0)), R @ Vector((0, 0, 1))


def aim_head(rig, fwd_t, neck_share=0.4):
    fwd_t = fwd_t.normalized()
    # level with the horizon; but looking steeply down (at the ball by the feet) or up, the world's up stops saying
    # which way the head is rolled and it can spin round: lean on the head's own up from the body's pose there
    _f, up_now = head_frame(rig)
    steep = max(0.0, min(1.0, (abs(fwd_t.z) - 0.55) / 0.3))
    up_t = Vector((0, 0, 1)).lerp(up_now, steep)
    up_t = (up_t - fwd_t * up_t.dot(fwd_t)).normalized()

    def rot():
        fwd, up = head_frame(rig)
        Mc = Matrix((fwd, up, fwd.cross(up))).transposed()
        Mt = Matrix((fwd_t, up_t, fwd_t.cross(up_t))).transposed()
        return (Mt @ Mc.inverted()).to_quaternion()

    rotate_world(rig, "neck_01", Quaternion().slerp(rot(), neck_share))
    rotate_world(rig, "head", rot())


def _reset_pose(rig):
    for p in rig.pose.bones:
        p.rotation_mode = "QUATERNION"
        p.location = (0.0, 0.0, 0.0)
        p.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        p.scale = (1.0, 1.0, 1.0)
    upd()


def _set_foot(rig, s, ankle, yaw_deg=0.0):
    """Foot + ball keep their rest orientation (flat on the turf), moved to the ankle and turned about Z."""
    rest_f = rig.data.bones[f"foot_{s}"].matrix_local.copy()
    rest_b = rig.data.bones[f"ball_{s}"].matrix_local.copy()
    R = Matrix.Translation(ankle) @ Matrix.Rotation(math.radians(yaw_deg), 4, "Z") @ Matrix.Translation(-rest_f.translation)
    P(rig, f"foot_{s}").matrix = R @ rest_f
    upd()
    P(rig, f"ball_{s}").matrix = R @ rest_b
    upd()


def _stance_body(rig, k, spread=-0.045, front_yaw=14.0):
    """k in [0, 1]: crouch depth (knee flex + hip hinge). Side-on right-hander, left shoulder to the bowler (+X)."""
    _reset_pose(rig)
    rest = {s: rig.data.bones[f"foot_{s}"].head_local.copy() for s in "lr"}
    ank = {"l": rest["l"] + Vector((spread, 0.0, 0.0)), "r": rest["r"] - Vector((spread, 0.0, 0.0))}
    translate_world(rig, "pelvis", Vector((0.0, 0.03 + 0.035 * k, -(0.045 + 0.075 * k))))
    for s, sg in (("l", 1.0), ("r", -1.0)):
        two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", ank[s], Vector((0.35 * sg, -1.0, 0.0)))
        _set_foot(rig, s, P(rig, f"calf_{s}").tail.copy(), front_yaw if s == "l" else 0.0)
    for n, bend in (("spine_01", 9.0), ("spine_02", 9.0), ("spine_03", 8.0)):
        rotate_world(rig, n, Quaternion(Vector((1, 0, 0)), math.radians(bend * (1.0 + 0.7 * k))))
    rotate_world(rig, "spine_02", Quaternion(Vector((0, 0, 1)), math.radians(7.0)))
    rotate_world(rig, "spine_03", Quaternion(Vector((0, 1, 0)), math.radians(-6.0)))
    aim_head(rig, Vector((1.0, -0.10, -0.06)))


def _grip_frame(h, F, s):
    """Hand frame for a hand holding a handle whose downward direction is h, given the hand's forward axis F.
    The handle lies across the palm from the heel (pinky side) to the index finger."""
    D = (h.cross(F) if s == "l" else F.cross(h)).normalized()
    Lh = (F.cross(D) if s == "l" else D.cross(F)).normalized()
    return F, Lh, D


def _elbow(S, L1, L2, W, pole):
    Dv = W - S
    d = max(1e-4, min(Dv.length, L1 + L2 - 1e-4))
    dn = Dv.normalized()
    a = (L1 * L1 - L2 * L2 + d * d) / (2 * d)
    hh = math.sqrt(max(0.0, L1 * L1 - a * a))
    pp = (pole - dn * pole.dot(dn)).normalized()
    return S + dn * a + pp * hh


WRIST_OFS = (0.125, 0.02)   # fallback grip point from the wrist: along F, and palm-side


def grip_offsets(rig, s, handle_r=0.0195, finger_r=0.0165):
    """Where a handle of radius handle_r sits in this hand when the fingers wrap it: fit a circle through the
    curled middle finger's joints (in the hand's F/D plane) and pick the curl whose circle leaves exactly
    handle_r + finger_r (finger + glove padding) between the bone line and the handle axis.
    Returns (along F, along D, curl base)."""
    import numpy as np
    best = None
    for k in range(0, 25):
        base = 0.55 + k * 0.03
        _reset_pose(rig)
        curl_fingers(rig, s, base=base)
        H, F, Lh, D = posed_hand_frame(rig, s)
        pts = [P(rig, "middle_01_" + s).head, P(rig, "middle_02_" + s).head,
               P(rig, "middle_03_" + s).head, P(rig, "middle_03_" + s).tail]
        xy = np.array([[(q - H).dot(F), (q - H).dot(D)] for q in pts])
        A = np.c_[xy, np.ones(len(xy))]
        bb = -(xy ** 2).sum(1)
        (a1, b1, c1), *_ = np.linalg.lstsq(A, bb, rcond=None)
        cx, cy = -a1 / 2, -b1 / 2
        r = math.sqrt(max(1e-9, cx * cx + cy * cy - c1))
        err = abs(r - (handle_r + finger_r))
        if best is None or err < best[0]:
            best = (err, cx, cy, base, r)
    _reset_pose(rig)
    err, cx, cy, base, r = best
    print(f"GRIP {s}: handle centre {cx * 1000:.0f} mm along F, {cy * 1000:.0f} mm along D, curl base {base:.2f}, "
          f"wrap radius {r * 1000:.0f} mm")
    return cx, cy, base
# angle between the hand's forward axis and the handle: the handle runs diagonally across the palm, from the heel of
# the hand to the base of the index finger, and the fingers wrap round it (at 35 deg it lay along the fingers, which
# could not close round it; at 60 the top wrist had to bend 85 deg). Chosen with a sweep that measured how much of
# the handle shows through the gloves from 12 directions round it (28 deg, hands rolled 45 deg: at most 40% from any
# side, 22% on average; the curled-finger fit before: 100% from the batter's front)
GRIP_PHI = math.radians(28.0)
FACE_ROT = -45.0  # turn the preferred facing of the backs of the hands about the vertical (deg)
GRIP_OFS = None  # (along F, along D, unused) handle centre in the hand frame; None: fit it from the curled fingers
FACE_W = 60.0  # how much keeping the back of the hand towards its preferred side outweighs a straight wrist (deg)


def _plan_hand(rig, s, G, h, pole, face_pref, ofs=None):
    """Roll of the hand around the handle that keeps the wrist least bent and the hand facing the right way.
    Returns (cost, F, Lh, D, W, margin) or None if no roll lets the arm reach."""
    S = P(rig, f"upperarm_{s}").head.copy()
    L1, L2 = P(rig, f"upperarm_{s}").length, P(rig, f"lowerarm_{s}").length
    e1 = h.orthogonal().normalized()
    e2 = h.cross(e1).normalized()
    best = None
    for i in range(72):
        psi = TAU_ * i / 72
        F = (h * math.cos(GRIP_PHI) + (e1 * math.cos(psi) + e2 * math.sin(psi)) * math.sin(GRIP_PHI)).normalized()
        F, Lh, D = _grip_frame(h, F, s)
        W = (G - F * ofs[0] - D * ofs[1]) if ofs else (G - F * WRIST_OFS[0] + D * WRIST_OFS[1])
        margin = (L1 + L2) * 0.975 - (W - S).length
        if margin < 0:
            continue
        E = _elbow(S, L1, L2, W, pole)
        A = (W - E).normalized()
        dev = math.degrees(A.angle(F))
        cost = dev + FACE_W * (1.0 - D.dot(face_pref))
        if best is None or cost < best[0]:
            best = (cost, F, Lh, D, W, margin, dev)
    return best


TAU_ = 2 * math.pi


def batting_stance(rig, bat_length=0.86, grip_top=0.905, hands_gap=0.086, ground=0.0, handle_back=0.0):
    """Right-hander's stance: side-on, knees flexed, head level and turned to the bowler, bat grounded just in front
    of the back toe with the handle leaning to the front thigh, both hands on the handle with natural wrists.
    The crouch deepens until both arms reach. Returns the bat placement matrix (toe at origin, handle +Z, face -Y).
    handle_back: the handle's centre line lies this far behind the bat's origin axis (along the bat's +Y); the bat
    is shifted so that its handle, not its origin axis, runs through the hands."""
    L = bat_length * grip_top
    poles = {"l": Vector((1.0, -0.4, -0.4)), "r": Vector((-0.5, 0.3, -0.8))}
    for p in rig.pose.bones:
        p.rotation_mode = "QUATERNION"
    grip = {s: GRIP_OFS or grip_offsets(rig, s) for s in "lr"}
    face_l = (Quaternion(Vector((0.0, 0.0, 1.0)), math.radians(FACE_ROT)) @ Vector((1.0, -0.45, 0.0))).normalized()
    plan = None
    for ki in range(11):
        k = ki / 10
        _stance_body(rig, k)
        ball_r = P(rig, "ball_r").head.copy()
        knee_l = P(rig, "calf_l").head.copy()
        T = Vector((ball_r.x + 0.06, ball_r.y - 0.12, ground))
        Q = Vector((knee_l.x - 0.10, knee_l.y - 0.07, ground))
        dxy = (Q - T).length
        G_l = Vector((Q.x, Q.y, ground + math.sqrt(max(0.0, L * L - dxy * dxy))))
        Hd = (G_l - T).normalized()
        G_r = G_l - Hd * hands_gap
        h = -Hd
        pl = _plan_hand(rig, "l", G_l, h, poles["l"], face_l, grip["l"][:2])
        pr = _plan_hand(rig, "r", G_r, h, poles["r"], -face_l, grip["r"][:2])
        if ki in (0, 10):
            r3 = lambda v: tuple(round(c, 3) for c in v)
            print("STANCE dbg ball_r", r3(ball_r), "knee_l", r3(knee_l), "T", r3(T), "Q", r3(Q),
                  "sh_l", r3(P(rig, "upperarm_l").head), "sh_r", r3(P(rig, "upperarm_r").head),
                  "arm", round(P(rig, "upperarm_r").length + P(rig, "lowerarm_r").length, 3),
                  "G_r", r3(G_r), "dist_r", round((G_r - P(rig, "upperarm_r").head).length, 3))
        print(f"STANCE k={k:.1f} grip_z={G_l.z:.3f} reach_l={'%.0fmm' % (pl[5] * 1000) if pl else 'no'} "
              f"reach_r={'%.0fmm' % (pr[5] * 1000) if pr else 'no'}")
        if pl and pr:
            plan = (k, T, Hd, G_l, G_r, pl, pr)
            break
    if plan is None:
        raise RuntimeError("stance: arms cannot reach the bat even in the deepest crouch")
    k, T, Hd, G_l, G_r, pl, pr = plan
    print(f"STANCE crouch k={k:.1f} toe={tuple(round(c, 3) for c in T)} grip_top={tuple(round(c, 3) for c in G_l)} "
          f"lean={math.degrees(Hd.angle(Vector((0, 0, 1)))):.0f}deg")

    for _ in range(3):
        for s, G, pp in (("l", G_l, pl), ("r", G_r, pr)):
            _c, F_t, Lh_t, D_t, W, _m, _d = pp
            two_bone_ik(rig, f"upperarm_{s}", f"lowerarm_{s}", W, poles[s])
            # share the wrist twist with the forearm so the skin doesn't candy-wrap
            _H, F, Lh, D = posed_hand_frame(rig, s)
            R = (_frame(F_t, Lh_t, D_t) @ _frame(F, Lh, D).inverted()).to_quaternion()
            A = (P(rig, f"lowerarm_{s}").tail - P(rig, f"lowerarm_{s}").head).normalized()
            axis, ang = R.to_axis_angle()
            rotate_world(rig, f"lowerarm_{s}", Quaternion(A, axis.dot(A) * ang * 0.5))
            orient_hand(rig, s, F_t, Lh_t, D_t)
    # the fingers and thumbs close round the handle itself (the toe T, up the handle Hd)
    for s in "lr":
        wrap_fingers(rig, s, T, Hd)
    for s, pp in (("l", pl), ("r", pr)):
        _c, F_t, _Lh, D_t, W, _m, dev = pp
        fa = (P(rig, f"lowerarm_{s}").tail - P(rig, f"lowerarm_{s}").head).normalized()
        print(f"STANCE wrist_{s} error {(P(rig, f'hand_{s}').head - W).length * 1000:.1f} mm, "
              f"wrist bend {math.degrees(fa.angle(F_t)):.0f} deg (planned {dev:.0f}), back faces {tuple(round(c, 2) for c in D_t)}")

    # bat frame: Z along the handle, face (-Y) towards the bowler, opened a little to the off side; the handle's
    # centre line (handle_back behind the origin axis) is the line (T, Hd) the hands were planned round
    face = Vector((1.0, -0.25, 0.0))
    face = (face - Hd * face.dot(Hd)).normalized()
    Y = -face
    X = Y.cross(Hd)
    M = Matrix((X, Y, Hd)).transposed().to_4x4()
    M.translation = T - Y * handle_back
    print(f"STANCE bat origin {handle_back * 1000:.0f} mm in front of the handle line")
    return M


def bake_pose(rig, name, frames=(1,)):
    if rig.animation_data is None:
        rig.animation_data_create()
    act = bpy.data.actions.new(name)
    rig.animation_data.action = act
    for f in frames:
        for p in rig.pose.bones:
            p.keyframe_insert("rotation_quaternion", frame=f)
            p.keyframe_insert("location", frame=f)
    act.use_fake_user = True
    return act


def attach_socket(rig, name, bone, world_matrix):
    """Empty parented to a bone at a world placement (in the current pose); exported as a child of the joint."""
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.empty_display_size = 0.05
    e.parent = rig
    e.parent_type = "BONE"
    e.parent_bone = bone
    upd()
    e.matrix_world = world_matrix
    upd()
    return e
