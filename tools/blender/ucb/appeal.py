"""The bowler's appeal (the quick and the spinner alike), branched from the follow-through just after the left foot
lands (T2 + 0.06, the right foot swinging through): he checks his run with the right foot, pivots on its ball over
his left shoulder (the way the delivery has already turned him) to face the umpire behind him, and goes up with both
arms, shouting; holds it; then lets them down.

The runtime cross-fades from 'bowl' to 'appeal' at the appeal (and shifts the root by the difference between the two
clips' pelvis positions there), so the clip starts exactly on the delivery's pose at the branch.

Armature space: forward -Y, left +X, up +Z; the umpire stands behind the bowler's stumps, at +Y."""
import math
from mathutils import Vector, Quaternion
from . import anim as AN

UP = Vector((0.0, 0.0, 1.0))
UMPIRE = Vector((0.0, 3.1, 1.72))
S_PLANT, S_ROUND, S_UP, S_HOLD, S_DOWN, S_END = 0.22, 0.48, 0.56, 1.45, 2.05, 2.3


def _q(deg):
    return Quaternion(UP, math.radians(deg))


def _k(s, a, b):
    return AN.smooth01((s - a) / (b - a))


def _ball_of(rig, side, ankle, yaw):
    a0, b0 = AN.foot_vectors(rig, side)
    q, _ = AN.foot_quat(yaw, 0.0)
    return ankle + q @ (b0 - a0)


def bowler_appeal(rig, c0, ank, arm):
    """c0: the delivery's controls at the branch; ank: the ankle height of a flat foot; arm: upper arm + forearm.
    Returns fn(s) -> controls for s in [0, S_END]."""
    B = rig.data.bones
    pel_rest = B["pelvis"].head_local
    SH = {s: B[f"upperarm_{s}"].head_local - pel_rest for s in "lr"}     # shoulders from the pelvis, standing
    G = {"l": 1.0, "r": -1.0}
    P0 = Vector(c0["pelvis"])
    yaw0, pitch0, roll0 = c0["pelvis_rot"]
    syaw0, spitch0, sroll0 = c0["spine_rot"]
    L0, R0 = Vector(c0["foot_l"]), Vector(c0["foot_r"])
    Ly0, Lp0, Lt0 = c0["foot_l_yaw"], c0["foot_l_pitch"], c0["toe_l"]
    Ry0, Rp0, Rt0 = c0["foot_r_yaw"], c0["foot_r_pitch"], c0["toe_r"]
    look0 = Vector(c0["look"])

    # the check step lands ahead of the left foot, toes turned in; he pivots on its ball; the left foot steps round
    RY_LAND, RY_END, LY_END = 70.0, 168.0, 192.0
    RA = Vector((L0.x + 0.06, L0.y - 0.52, ank))
    R_BALL = _ball_of(rig, "r", RA, RY_LAND)
    RF = AN.ankle_for_ball(rig, "r", R_BALL, RY_END, 0.0)
    LA = RF + _q(180.0) @ Vector((0.44, 0.04, 0.0))       # his left, standing square to the umpire
    LA.z = ank
    L_BALL = _ball_of(rig, "l", L0, Ly0)
    PA = 0.5 * (LA + RF)
    pel = AN.Curve([(0.0, P0), (S_PLANT, P0 + Vector((0.05, -0.34, -0.03))),
                    (S_ROUND, Vector((PA.x, PA.y + 0.03, 0.90))), (S_UP, Vector((PA.x, PA.y + 0.03, 0.935))),
                    (S_HOLD, Vector((PA.x, PA.y + 0.02, 0.925))), (S_END, Vector((PA.x, PA.y, 0.95)))])
    yaw = AN.Curve([(0.0, yaw0), (S_PLANT, 68.0), (S_ROUND, 176.0), (S_UP, 180.0), (S_END, 180.0)])
    pitch = AN.Curve([(0.0, pitch0), (S_PLANT, 8.0), (S_UP, -4.0), (S_HOLD, -3.0), (S_END, 2.0)])
    roll = AN.Curve([(0.0, roll0), (S_PLANT, 0.0), (S_END, 0.0)])
    spine = AN.Curve([(0.0, (syaw0, spitch0, sroll0)), (S_PLANT, (6.0, 6.0, 0.0)), (S_UP, (0.0, -10.0, 0.0)),
                      (S_HOLD, (0.0, -9.0, 0.0)), (S_DOWN, (0.0, 2.0, 0.0)), (S_END, (0.0, 3.0, 0.0))])

    def shoulder(side, s):
        return pel(s) + _q(yaw(s) + spine(s)[0]) @ SH[side]

    # arms in the body's frame (forward -Y, left +X), turned with him: from the follow-through, out and up past the
    # shoulders, high and a little forward (pumping while the shout goes up), then down to his sides
    hand_local = {}
    for side in "lr":
        g = G[side]
        h0 = _q(yaw0 + syaw0).inverted() @ (Vector(c0[f"hand_{side}"]) - shoulder(side, 0.0))
        up = Vector((0.30 * g, -0.16, 1.0)).normalized() * (0.96 * arm)
        hand_local[side] = AN.Curve([(0.0, h0), (S_PLANT + 0.06, Vector((0.42 * g, -0.20, -0.12))),
                                     (S_UP, up), (S_HOLD, up), (S_DOWN, Vector((0.36 * g, -0.22, -0.30))),
                                     (S_END, Vector((0.06 * g, -0.03, -0.95 * arm)))])
    k_frame = lambda s: _k(s, 0.0, S_PLANT)

    def fn(s):
        y, sp = yaw(s), spine(s)
        c = {"pelvis": pel(s), "pelvis_rot": (y, pitch(s), roll(s)), "spine_rot": tuple(sp)}
        # ---- feet
        if s < S_PLANT:
            k = _k(s, 0.0, S_PLANT)
            r = R0.lerp(RA, k) + Vector((0.0, 0.0, 0.07 * math.sin(math.pi * k) * (1.0 - k)))
            c.update({"foot_r": r, "foot_r_yaw": Ry0 + (RY_LAND - Ry0) * k, "foot_r_pitch": Rp0 * (1.0 - k),
                      "toe_r": Rt0 * (1.0 - k)})
        else:
            k = _k(s, S_PLANT, S_ROUND)
            ry = RY_LAND + (RY_END - RY_LAND) * k
            heel = 12.0 * math.sin(math.pi * k)              # up on the ball for the pivot
            c.update({"foot_r": AN.ankle_for_ball(rig, "r", R_BALL, ry, heel), "foot_r_yaw": ry,
                      "foot_r_pitch": heel, "toe_r": -heel})
        lift0 = S_PLANT + 0.02
        if s < lift0:
            heel = Lp0 + (30.0 - Lp0) * _k(s, 0.0, lift0)    # the heel comes up as the weight goes on the right
            c.update({"foot_l": AN.ankle_for_ball(rig, "l", L_BALL, Ly0, heel), "foot_l_yaw": Ly0,
                      "foot_l_pitch": heel, "toe_l": -heel})
        else:
            k = _k(s, lift0, S_ROUND)
            start = AN.ankle_for_ball(rig, "l", L_BALL, Ly0, 30.0)
            l = start.lerp(LA, k) + Vector((0.0, 0.0, 0.11 * math.sin(math.pi * k)))
            c.update({"foot_l": l, "foot_l_yaw": Ly0 + (LY_END - Ly0) * k, "foot_l_pitch": 30.0 * (1.0 - k),
                      "toe_l": -30.0 * (1.0 - k)})
        # ---- arms
        qa = _q(y + sp[0])
        k_up = _k(s, S_PLANT, S_UP) * (1.0 - _k(s, S_HOLD, S_END))
        pump = math.sin(2.0 * math.pi * 2.4 * (s - S_UP)) * _k(s, S_UP, S_UP + 0.12) * (1.0 - _k(s, S_HOLD - 0.1, S_HOLD + 0.2))
        for side in "lr":
            g = G[side]
            h = shoulder(side, s) + qa @ hand_local[side](s) + Vector((0.0, 0.0, 0.035 * pump))
            c[f"hand_{side}"] = h
            F_up, D_up = qa @ Vector((0.12 * g, -0.22, 1.0)), qa @ Vector((0.0, 1.0, 0.2))
            F_dn, D_dn = qa @ Vector((0.06 * g, -0.12, -1.0)), qa @ Vector((g, 0.15, 0.0))
            kf = k_frame(s)
            F = F_dn.lerp(F_up, k_up)
            D = D_dn.lerp(D_up, k_up)
            if side == "r" and "hand_r_frame" in c0 and kf < 1.0:
                F0, D0 = c0["hand_r_frame"]
                F, D = Vector(F0).lerp(F, kf), Vector(D0).lerp(D, kf)
            c[f"hand_{side}_F"], c[f"hand_{side}_D"] = F, D
            c[f"elbow_{side}"] = qa @ Vector((1.0 * g, 0.3, -0.35)).lerp(Vector((1.0 * g, 0.15, -0.05)), k_up)
            c[f"clav_{side}"] = 16.0 * k_up
            c[f"fingers_{side}"] = 0.35 - 0.25 * k_up
            c[f"thumb_{side}"] = (0.2, 0.3, 0.2)
        c["look"] = look0.lerp(UMPIRE, _k(s, 0.06, S_ROUND - 0.04))
        return c

    return fn
