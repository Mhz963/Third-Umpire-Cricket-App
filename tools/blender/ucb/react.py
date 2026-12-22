"""Reactions to a wrong call (the user's list, 22 December 2026): "for every wrong call ... the batter must throw his
bat brutally on the ground, slap his forehead, must be very angry ... for the bowler he should kick in the air, the
fielders must do angry reactions to the umpire".

fuming(rig, b, meshes, end, umpire): a fielder or the keeper, standing at the end of his appeal (`end`: that clip's
last controls): both hands on his head in disbelief, leaning back and shaking his head; arms flung out wide at the
umpire, palms up ("what was that?"); then hands on hips, glaring at him. fn(t) for t in [0, F_END].

kick(rig, b, meshes, c0, umpire): the bowler, standing square to the umpire at the end of his appeal (c0): hands on
his head; winds his right leg back and kicks the air hard, fists clenched and arms flung out; stamps down; hands on
hips, glaring at the umpire and shaking his head. fn(t) for t in [0, K_END].

Both pose the trunk first and then put the hands where that posed body has its head, chest and hips (Hands), so a
hand on the head stays on it as he leans back or shakes it.

fling(...): the batter's bat once he lets go of it: a rod in the plane of his swing, under gravity, bouncing off the
turf on its toe and its handle until it lies flat (samples of the bat socket's armature-space matrix).

sheet(rig, meshes, shots, out_dir): stills of baked clips for checking by eye (Cycles on the CPU).

Armature space: forward -Y, left +X, up +Z (the bowler's appeal ends turned round: c0's pelvis yaw says which way)."""
import math
import os
import bpy
from mathutils import Vector, Quaternion
from . import anim as AN
from . import clips as K

UP = Vector((0.0, 0.0, 1.0))
F_HEAD, F_LET, F_OUT, F_PUMP, F_HIPS, F_END = 0.34, 1.05, 1.38, 1.95, 2.45, 3.0
K_S0, K_HEAD, K_BACK, K_KICK, K_LAND, K_HIPS, K_END = 0.42, 0.30, 0.62, 0.84, 1.12, 1.6, 2.6


def smooth(t, a, b):
    return AN.smooth01((t - a) / (b - a))


# ------------------------------------------------------------------------------------------------ hand targets
def head_points(rig, meshes):
    """The top of the head and the front of it at brow height (a cap's or a helmet's included), armature space at
    rest: from the vertices skinned to 'head'."""
    inv = rig.matrix_world.inverted()
    pts = []
    for m in meshes:
        g = m.vertex_groups.get("head")
        if g is None:
            continue
        M = inv @ m.matrix_world
        for v in m.data.vertices:
            for e in v.groups:
                if e.group == g.index and e.weight > 0.5:
                    pts.append(M @ v.co)
                    break
    head = rig.data.bones["head"].head_local
    top = max(pts, key=lambda p: p.z)
    crown = Vector((head.x, head.y + 0.01, top.z))
    brow = top.z - 0.08
    near = [p for p in pts if abs(p.z - brow) < 0.02 and abs(p.x - head.x) < 0.04]
    front = min(near, key=lambda p: p.y) if near else head + Vector((0.0, -0.11, 0.1))
    return crown, Vector((head.x, front.y, brow))


def carried(rig, bone, rest_pt):
    """A rest-pose point (armature space) where `bone`, as posed now, carries it."""
    B, P = rig.data.bones[bone], rig.pose.bones[bone]
    return P.matrix @ (B.matrix_local.inverted() @ Vector(rest_pt))


def turned(rig, bone, rest_dir):
    B, P = rig.data.bones[bone], rig.pose.bones[bone]
    return (P.matrix.to_3x3() @ (B.matrix_local.to_3x3().inverted() @ Vector(rest_dir))).normalized()


class Hands:
    """Named hand targets, each defined on the body at rest and carried by a bone (the head, the chest, the pelvis):
    at(name, side) -> (wrist, F finger direction, D back-of-hand direction, elbow pole, finger curl), as posed now."""

    def __init__(self, rig, b, meshes):
        self.rig = rig
        self.crown, self.brow = head_points(rig, meshes)
        A = b.arm
        d = self.defs = {}
        for s in "lr":
            g = b.sgn[s]
            sh = b.sh[s]
            # the palm flat on the crown, the fingers back over it, the elbows out
            F = Vector((-0.55 * g, 0.35, 0.35)).normalized()
            palm = self.crown + Vector((0.045 * g, 0.015, -0.004))
            d["head", s] = ("head", palm - F * 0.085, F, (0.15 * g, 0.15, 1.0), (g, -0.4, 0.25), 0.15)
            d["lift", s] = ("spine_03", sh + Vector((0.3 * g, -0.75, 0.3)).normalized() * (0.62 * A),
                            (0.1 * g, -0.3, 1.0), (0.2 * g, -1.0, 0.0), (g, 0.2, -0.6), 0.3)
            # flung out wide, palms up
            d["out", s] = ("spine_03", sh + Vector((0.85 * g, -0.5, -0.15)).normalized() * (0.93 * A),
                           (0.7 * g, -0.7, 0.05), (0.1 * g, 0.1, -1.0), (0.3 * g, 0.3, -1.0), 0.06)
            d["drop", s] = ("spine_03", sh + Vector((0.3 * g, -0.3, -0.9)).normalized() * (0.9 * A),
                            (0.1 * g, -0.2, -1.0), (g, 0.1, 0.0), (g, 0.4, -0.3), 0.3)
            d["side", s] = ("spine_03", b.side_hand(s, fwd=0.03), (0.08 * g, -0.12, -1.0), (g, 0.1, 0.0),
                            (0.3 * g, 1.0, 0.0), 0.3)
            # hands on hips: the heel of the hand on the hip bone, the fingers forward and down, the elbows out
            hip = b.hip[s]
            d["hip", s] = ("pelvis", (hip.x + 0.115 * g, hip.y - 0.01, hip.z + 0.13), (-0.25 * g, -0.5, -0.8),
                           (g, 0.15, 0.1), (g, 0.6, 0.0), 0.35)
            # fists, flung as he kicks: the left forward, the right back
            if s == "l":
                d["fling", s] = ("spine_03", sh + Vector((0.5 * g, -0.85, -0.1)).normalized() * (0.92 * A),
                                 (0.35 * g, -0.9, 0.1), (g, 0.0, 0.3), (g, 0.3, -0.5), 1.35)
            else:
                d["fling", s] = ("spine_03", sh + Vector((0.5 * g, 0.6, -0.6)).normalized() * (0.92 * A),
                                 (0.3 * g, 0.6, -0.75), (g, -0.2, 0.0), (g, -0.2, -0.4), 1.35)
            d["fwd_down", s] = ("spine_03", sh + Vector((0.15 * g, -0.7, -0.7)).normalized() * (0.95 * A),
                                (0.1 * g, -0.6, -0.8), (g, 0.0, 0.2), (g, 0.4, -0.3), 0.2)
        # the right palm slapped on the forehead (the helmet's peak), the fingers up and across it
        F = Vector((0.45, -0.05, 0.89)).normalized()
        D = Vector((0.0, -1.0, 0.1)).normalized()
        palm = self.brow + Vector((-0.01, -0.01, 0.0))
        d["slap", "r"] = ("head", palm - F * 0.085 + D * 0.02, F, D, (-1.0, 0.1, -0.4), 0.1)
        d["chest", "r"] = ("head", palm - F * 0.085 + Vector((-0.08, -0.16, -0.22)), (0.3, -0.3, 0.9), (0.0, -1.0, 0.2),
                           (-1.0, 0.3, -0.5), 0.2)

    def add(self, name, side, bone, wrist, F, D, pole, curl):
        self.defs[name, side] = (bone, wrist, F, D, pole, curl)

    def at(self, name, s):
        bone, H, F, D, E, curl = self.defs[name, s]
        r = self.rig
        return carried(r, bone, H), turned(r, bone, F), turned(r, bone, D), turned(r, bone, E), curl


def _mix(A, B, k):
    return tuple(x.lerp(y, k) if isinstance(x, Vector) else x + (y - x) * k for x, y in zip(A, B))


def _arc(A, B, C, k):
    """A quadratic through B at k = 0.5 (a sweep that doesn't stop at B)."""
    out = []
    for a, b2, c in zip(A, B, C):
        m = 2.0 * b2 - 0.5 * (a + c)
        out.append(a * (1.0 - k) ** 2 + m * (2.0 * k * (1.0 - k)) + c * (k * k))
    return tuple(out)


def follow(keys, t, get):
    """keys: [(t, name[, via[, 'in']])]: eased from key to key, sweeping through `via` on the way (no stop), or
    speeding up into the key ('in': a slap lands at full speed)."""
    if t <= keys[0][0]:
        return get(keys[0][1])
    for prev, cur in zip(keys, keys[1:]):
        t0, t1 = prev[0], cur[0]
        if t <= t1:
            u = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
            k = u * u if len(cur) > 3 and cur[3] == "in" else AN.smooth01(u)
            A, C = get(prev[1]), get(cur[1])
            if len(cur) > 2 and cur[2]:
                return _arc(A, get(cur[2]), C, k)
            return _mix(A, C, k)
    return get(keys[-1][1])


def hand_controls(c, s, tgt, clav=0.0, thumb=(0.15, 0.2, 0.15), lift=None):
    H, F, D, E, curl = tgt
    c[f"hand_{s}"] = H + (lift or Vector())
    c[f"hand_{s}_F"], c[f"hand_{s}_D"] = F, D
    c[f"elbow_{s}"] = E
    c[f"clav_{s}"] = clav
    c[f"fingers_{s}"] = curl
    c[f"thumb_{s}"] = thumb if curl < 1.0 else (0.5, 0.75, 0.6)


def start_of(end, b):
    return {s: (Vector(end[f"hand_{s}"]), Vector(end[f"hand_{s}_F"]), Vector(end[f"hand_{s}_D"]),
                Vector(end.get(f"elbow_{s}", (b.sgn[s], 0.3, -0.4))), float(end.get(f"fingers_{s}", 0.3)))
            for s in "lr"}


# ------------------------------------------------------------------------------------------------ the fielders
def fuming(rig, b, meshes, end, umpire):
    hands = Hands(rig, b, meshes)
    P0 = Vector(end["pelvis"])
    y0, p0, r0 = end["pelvis_rot"]
    sy0, sp0, sr0 = end["spine_rot"]
    feet = {k: v for k, v in end.items() if k.startswith(("foot_", "toe_", "knee_"))}
    start = start_of(end, b)
    keys = [(0.0, "start"), (F_HEAD, "head", "lift"), (F_LET, "head"), (F_OUT, "out"), (F_PUMP, "out"),
            (F_HIPS, "hip", "drop"), (F_END, "hip")]

    def fn(t):
        k_head = smooth(t, 0.05, F_HEAD) * (1.0 - smooth(t, F_LET, F_OUT))
        k_out = smooth(t, F_LET + 0.1, F_OUT) * (1.0 - smooth(t, F_PUMP, F_HIPS))
        k_hip = smooth(t, F_PUMP + 0.2, F_HIPS)
        shake = math.sin(2 * math.pi * 1.7 * (t - F_HEAD)) * smooth(t, F_HEAD, F_HEAD + 0.15) * (1.0 - smooth(t, F_LET - 0.25, F_LET))
        shake2 = math.sin(2 * math.pi * 1.5 * (t - F_HIPS - 0.1)) * smooth(t, F_HIPS, F_HIPS + 0.15) * (1.0 - smooth(t, F_END - 0.3, F_END))
        pump = math.sin(2 * math.pi * 2.2 * (t - F_OUT)) * smooth(t, F_OUT, F_OUT + 0.1) * (1.0 - smooth(t, F_PUMP - 0.15, F_PUMP))
        c = dict(feet)
        c["pelvis"] = P0 + Vector((0.0, 0.012 * k_head - 0.012 * k_out, -0.008 * k_out))
        c["pelvis_rot"] = (y0, p0 - 4.0 * k_head + 3.0 * k_out - 1.0 * k_hip, r0)
        c["spine_rot"] = (sy0 + 5.0 * shake + 3.0 * shake2, sp0 - 9.0 * k_head + 7.0 * k_out - 5.0 * k_hip, sr0)
        c["look"] = umpire + Vector((7.0 * shake + 4.0 * shake2, 0.0, 6.0 * k_head))
        K.solve(rig, c)        # the trunk first: the hands go where it puts the head, the chest and the hips
        for s in "lr":
            tgt = follow(keys, t, lambda name, s=s: start[s] if name == "start" else hands.at(name, s))
            hand_controls(c, s, tgt, clav=10.0 * k_head + 10.0 * k_out, lift=Vector((0.0, 0.0, 0.035 * pump)))
        return c
    return fn


# ------------------------------------------------------------------------------------------------ the bowler
def kick(rig, b, meshes, c0, umpire):
    hands = Hands(rig, b, meshes)
    y0, p0, r0 = c0["pelvis_rot"]
    sy0, sp0, sr0 = c0["spine_rot"]
    q0 = Quaternion(UP, math.radians(y0))
    fwd, left = q0 @ Vector((0.0, -1.0, 0.0)), q0 @ Vector((1.0, 0.0, 0.0))
    P0 = Vector(c0["pelvis"])
    RF, LF = Vector(c0["foot_r"]), Vector(c0["foot_l"])
    RY, LY = c0["foot_r_yaw"], c0["foot_l_yaw"]
    LAND = RF + fwd * 0.32
    down = Vector((0.0, 0.0, -1.0))
    pel = AN.Curve([(0.0, P0), (K_HEAD, P0 - fwd * 0.02), (K_BACK, P0 - fwd * 0.06 + down * 0.02),
                    (K_KICK, P0 + fwd * 0.05 + down * 0.045), (K_LAND, P0 + fwd * 0.15 + down * 0.06),
                    (K_HIPS, P0 + fwd * 0.16), (K_END, P0 + fwd * 0.16)])
    yaw = AN.Curve([(0.0, y0), (K_BACK, y0 - 6.0), (K_KICK, y0 + 12.0), (K_LAND, y0 + 4.0), (K_HIPS, y0), (K_END, y0)])
    pitch = AN.Curve([(0.0, p0), (K_HEAD, -3.0), (K_BACK, 8.0), (K_KICK, -14.0), (K_LAND, 10.0), (K_HIPS, 0.0), (K_END, -1.0)])
    roll = AN.Curve([(0.0, r0), (K_BACK, 3.0), (K_KICK, 6.0), (K_LAND, 0.0), (K_END, 0.0)])
    spine = AN.Curve([(0.0, (sy0, sp0, sr0)), (K_HEAD, (0.0, -10.0, 0.0)), (K_BACK, (6.0, 12.0, 0.0)),
                      (K_KICK, (-14.0, -12.0, 0.0)), (K_LAND, (-4.0, 18.0, 0.0)), (K_HIPS, (0.0, -5.0, 0.0)),
                      (K_END, (0.0, -3.0, 0.0))])
    look0 = Vector(c0["look"])
    look = AN.Curve([(0.0, look0), (K_HEAD, umpire + UP * 5.0), (K_BACK, P0 + fwd * 2.0 + down * 0.7),
                     (K_KICK, P0 + fwd * 4.0), (K_LAND, P0 + fwd * 1.6 + down * 0.9), (K_HIPS, umpire), (K_END, umpire)])
    feet_l = {"foot_l": LF, "foot_l_yaw": LY, "foot_l_pitch": 0.0, "toe_l": 0.0, "knee_l": fwd + UP * 0.05}

    def trunk(t):
        sp = spine(t)
        c = {"pelvis": pel(t), "pelvis_rot": (yaw(t), pitch(t), roll(t)), "spine_rot": tuple(sp), "look": look(t)}
        c.update(feet_l)
        c.update({"foot_r": RF, "foot_r_yaw": RY, "foot_r_pitch": 0.0, "toe_r": 0.0})
        return c

    def leg_at(t, ankle):
        """(swing angle from straight down, forward +; length; sideways) of an ankle from the right hip at t."""
        K.solve(rig, trunk(t))
        v = ankle - rig.pose.bones["thigh_r"].head
        lat = v.dot(left)
        vp = v - left * lat
        return math.degrees(math.atan2(vp.dot(fwd), -vp.dot(UP))), vp.length, lat

    L = (b.hip["r"] - b.ank["r"]).length
    th0, L0, lat0 = leg_at(K_S0, RF)
    th1, L1, lat1 = leg_at(K_LAND, LAND)
    theta = AN.Curve([(K_S0, th0), (K_BACK, -42.0), (K_KICK, 78.0), (K_KICK + 0.12, 60.0), (K_LAND, th1)])
    length = AN.Curve([(K_S0, L0), (K_BACK, 0.80 * L), (K_KICK, 0.985 * L), (K_KICK + 0.12, 0.97 * L), (K_LAND, L1)])
    side = AN.Curve([(K_S0, lat0), (K_KICK, 0.5 * lat0), (K_LAND, lat1)])
    f_pitch = AN.Curve([(0.0, c0.get("foot_r_pitch", 0.0)), (K_S0, 0.0), (K_S0 + 0.08, 25.0), (K_BACK, 60.0),
                        (K_KICK, -5.0), (K_KICK + 0.12, 5.0), (K_LAND, 0.0), (K_END, 0.0)])
    f_yaw = AN.Curve([(0.0, RY), (K_S0, RY), (K_BACK, y0), (K_LAND, y0 - 8.0), (K_END, y0 - 8.0)])
    f_toe = AN.Curve([(0.0, c0.get("toe_r", 0.0)), (K_S0, 0.0), (K_S0 + 0.08, -25.0), (K_BACK, 0.0), (K_END, 0.0)])
    start = start_of(c0, b)
    keys = [(0.0, "start"), (K_HEAD, "head", "lift"), (0.50, "head"), (K_KICK, "fling"), (K_LAND + 0.06, "drop"),
            (K_HIPS, "hip"), (K_END, "hip")]

    def fn(t):
        c = trunk(t)
        shake = math.sin(2 * math.pi * 1.6 * (t - K_HIPS - 0.25)) * smooth(t, K_HIPS + 0.2, K_HIPS + 0.35) * (1.0 - smooth(t, K_END - 0.35, K_END))
        c["look"] = c["look"] + left * (1.4 * shake)
        K.solve(rig, c)
        hip = rig.pose.bones["thigh_r"].head.copy()
        if K_S0 < t < K_LAND:
            a = math.radians(theta(t))
            ank = hip + (fwd * math.sin(a) - UP * math.cos(a)) * length(t) + left * side(t)
            ank.z = max(ank.z, RF.z)
        else:
            ank = RF if t <= K_S0 else LAND
        c.update({"foot_r": ank, "foot_r_yaw": f_yaw(t), "foot_r_pitch": f_pitch(t), "toe_r": f_toe(t),
                  "knee_r": fwd + UP * 0.3})
        k_head = smooth(t, 0.05, K_HEAD) * (1.0 - smooth(t, 0.5, K_KICK))
        for s in "lr":
            tgt = follow(keys, t, lambda name, s=s: start[s] if name == "start" else hands.at(name, s))
            hand_controls(c, s, tgt, clav=10.0 * k_head)
        return c
    return fn


# ------------------------------------------------------------------------------------------------ the bat
def fling(M_prev, M_rel, dt, ground, verts, t_end, a=0.33, L=0.96, rr=0.03, e=0.28, mu=0.6, fps=30):
    """The bat after it leaves the hand: M_prev, M_rel its socket's armature-space matrices a frame (dt) before and at
    the release; verts its mesh in the socket's frame (to lie flat on the turf at the end). A rod in the swing's
    plane (it turns about the world X axis): its centre of mass a metres up from the toe, contacts at the toe and the
    top of the handle (rr above the turf). Returns ([(t from the release, 4x4 matrix)] at fps until t_end, t at rest)."""
    p0, p1 = M_prev.to_translation(), M_rel.to_translation()
    R1 = M_rel.to_quaternion()
    z_prev = (M_prev.to_3x3() @ Vector((0, 0, 1))).normalized()
    z1 = (M_rel.to_3x3() @ Vector((0, 0, 1))).normalized()
    b_prev, b1 = math.atan2(z_prev.z, z_prev.y), math.atan2(z1.z, z1.y)
    db = (b1 - b_prev + math.pi) % (2 * math.pi) - math.pi
    w = max(-12.0, min(12.0, db / dt))            # rad/s about +X
    v_toe = (p1 - p0) / dt * 0.85
    ryz = math.hypot(z1.y, z1.z)
    beta = b1
    cy, cz = p1.y + a * ryz * math.cos(beta), p1.z + a * ryz * math.sin(beta)
    vy = v_toe.y - w * a * ryz * math.sin(beta)
    vz = v_toe.z + w * a * ryz * math.cos(beta)
    cx, vx = p1.x + a * z1.x, v_toe.x
    I = L * L / 12.0
    g = 9.81
    sub = 20
    h = 1.0 / (fps * sub)
    out = []
    rest = None
    n = int(round(t_end * fps))
    for i in range(n + 1):
        t = i / fps
        if rest is None and i > 0:
            for _ in range(sub):
                vz -= g * h
                cy += vy * h
                cz += vz * h
                cx += vx * h
                beta += w * h
                for d in (-a, L - a):           # the toe, the top of the handle
                    ry, rz = d * ryz * math.cos(beta), d * ryz * math.sin(beta)
                    if cz + rz < ground + rr:
                        pvz = vz + w * ry
                        if pvz < 0.0:
                            j = -(1.0 + e) * pvz / (1.0 + ry * ry / I)
                            vz += j
                            w += j * ry / I
                            pvy = vy - w * rz
                            jt = -pvy / (1.0 + rz * rz / I)
                            jt = max(-mu * j, min(mu * j, jt))
                            vy += jt
                            w -= jt * rz / I
                            vx *= 0.7
                        cz += ground + rr - (cz + rz)
            low = min(cz + d * ryz * math.sin(beta) for d in (-a, L - a))
            if t > 0.25 and low < ground + rr + 0.012 and math.hypot(vy, vz) < 0.25 and abs(w) < 2.0:
                rest = t
        R = Quaternion(Vector((1, 0, 0)), beta - b1) @ R1
        z = R @ Vector((0, 0, 1))
        out.append([t, Vector((cx, cy, cz)) - z * a, R])
    # lying flat: the handle level, rolled about it to whichever of the four flat sides is nearest, the lowest point
    # on the turf
    t_rest = rest if rest is not None else out[-1][0]
    _t, p_r, R_r = next(o for o in out if o[0] >= t_rest - 1e-6)
    zr = R_r @ Vector((0, 0, 1))
    zr_flat = Vector((zr.x, zr.y, 0.0)).normalized()
    Rf = zr.rotation_difference(zr_flat) @ R_r
    best = None
    for k in range(4):
        Q = Quaternion(zr_flat, k * math.pi / 2) @ Rf
        ang = (Q @ Vector((0, 1, 0))).angle(Vector((0, 0, 1)))
        lean = min(ang, math.pi - ang)
        if best is None or lean < best[0] - 1e-6:
            best = (lean, Q)
    Qf = best[1]
    low = min((Qf @ v).z for v in verts)
    pf = Vector((p_r.x, p_r.y, ground - low))
    for o in out:
        if o[0] > t_rest:
            k = AN.smooth01((o[0] - t_rest) / 0.18)
            o[1] = p_r.lerp(pf, k)
            o[2] = R_r.slerp(Qf, k)
    res = []
    for tt, p, R in out:
        M = R.to_matrix().to_4x4()
        M.translation = p
        res.append((tt, M))
    return res, t_rest


# ------------------------------------------------------------------------------------------------ stills
def sheet(rig, meshes, shots, out_dir, res=(320, 420), before=None):
    """shots: [(action, t, name, (cam_location, cam_target, fov_deg)), ...] (armature space); one still each into
    out_dir. before(action, t) runs before each still (props to place)."""
    os.makedirs(out_dir, exist_ok=True)
    for m in meshes:
        m.hide_viewport = False
        m.hide_render = False
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes.get("Background").inputs[0].default_value = (0.55, 0.65, 0.8, 1)
    if "sheet_sun" not in bpy.data.objects:
        sun = bpy.data.objects.new("sheet_sun", bpy.data.lights.new("sheet_sun", "SUN"))
        sun.data.energy = 3.5
        sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
        sc.collection.objects.link(sun)
        bpy.ops.mesh.primitive_plane_add(size=1, location=(0.0, 0.0, 0.0))
        turf = bpy.context.object
        turf.name = "sheet_turf"
        turf.scale = (40, 40, 1)
        mt = bpy.data.materials.new("sheet_turf")
        mt.diffuse_color = (0.18, 0.35, 0.12, 1)
        turf.data.materials.append(mt)
    cd = bpy.data.cameras.new("sheet_cam")
    cd.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("sheet_cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    for act, t, name, (loc, tgt, fov) in shots:
        rig.animation_data.action = act
        sc.frame_set(1 + int(round(t * 30)))
        if before:
            before(act, t)
        cam.location = rig.matrix_world @ Vector(loc)
        aim = rig.matrix_world @ Vector(tgt)
        cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
        cd.angle_y = math.radians(fov)
        sc.render.filepath = os.path.join(out_dir, f"{name}.png")
        bpy.ops.render.render(write_still=True)
    print("SHEET in", out_dir)
