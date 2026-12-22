"""Spinner clips: a right-arm finger spinner over the wicket (the same clip serves the off-spinner and the leg-spinner;
the ball's flight and turn come from the game).
'bowl' = a short jogged approach, a small gather hop, back-foot contact side-on, a short delivery stride, a high arm
that comes over at about two-thirds of the quick's speed, then a pivot on the front foot and a short walk-through,
with root motion.

Built like anim_bowler.py: the Quaternius jog (CC0) retargeted for the run-in, the legs on IK along the source's foot
paths; the delivery keyed with control curves for the pelvis, trunk, feet and hands, solved on the rig every frame.

Clip frame (armature space): forward -Y, left +X. The front foot's ankle lands at y = 0, as for the quick, so the game
places both bowlers the same way (world z = clip y + 8.95, world x = -clip x).

blender -b --python tools/blender/anim_spinner.py -- [--sheet] [--no-export]"""
import sys, os, json, math, importlib
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector, Quaternion, Matrix
import ucb.common as C
import ucb.pose as PO
import ucb.anim as AN
import ucb.export as EX
for m in (C, PO, AN, EX):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SHEET = "--sheet" in argv
EXPORT = "--no-export" not in argv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FPS = 30

bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "art", "spinner.blend"))
sc = bpy.context.scene
sc.render.fps = FPS
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig]
if rig.animation_data:
    rig.animation_data.action = None
for p in rig.pose.bones:
    p.rotation_mode = "QUATERNION"
P = rig.pose.bones
for m in meshes:                    # skip skinning the meshes on every pose update while solving
    m.hide_viewport = True
ANK = rig.data.bones["foot_l"].head_local.z      # ankle height with the foot flat on the turf
LOOK = Vector((0.0, -19.0, 0.75))                 # the batter's stumps
X0 = 0.04                                         # sideways shift of the whole delivery (+ = wider of the stumps)
PZ = rig.data.bones["pelvis"].head_local.z         # standing pelvis height: the keyed heights hang off it

# ------------------------------------------------------------------------------------------------ run-up
RT = AN.Retarget(rig, os.path.join(ROOT, "art", "src", "quaternius", "UAL1_Standard.glb"))
CLIP = "Jog_Fwd_Loop"
planted_l, speed_l, _zs, _ys = RT.foot_contacts(CLIP, "l")
planted_r, speed_r, _zs, _ys = RT.foot_contacts(CLIP, "r")
f0, f1 = (int(x) for x in RT.frames)
PERIOD = f1 - f0                    # frames per cycle (the last frame repeats the first)
V = 3.8                             # approach speed, m/s
v_src = 0.5 * (speed_l + speed_r)
# the library's jog is a 6 m/s run: quicken its cadence to a spinner's ~2.8 steps/s and shorten the strides to match
TIME_SCALE = 1.30
ALPHA = V / (v_src * RT.k * TIME_SCALE)   # fore-aft scale of the foot paths
BOB = 0.6                           # pelvis bounce kept
RT.use(CLIP)
src_ank, src_pel = [], []
for f in range(f0, f1):
    sc.frame_set(f)
    src_ank.append(RT.src.pose.bones[RT.map["foot_l"]].head.z)
    src_pel.append(RT.src.pose.bones[RT.map["pelvis"]].head.z)
SRC_ANK_Z = min(src_ank)
SRC_PEL_MEAN = sum(src_pel) / len(src_pel)
PUSH_L = planted_l[-1] + f0         # last planted frame of the left foot (source frames)
print(f"RUN {CLIP}: {PERIOD} f/cycle @{RT.fps:g}fps x{TIME_SCALE}, source foot speed {v_src:.2f}, stride scale "
      f"{ALPHA:.3f}, approach {V} m/s, left push-off at source frame {PUSH_L}")

T_TO = 1.60                         # take-off into the gather hop (left toe leaves the turf)
TO_ANKLE = Vector((0.44 + X0, 1.95))


def src_frame(t):
    f = PUSH_L + 0.5 + (t - T_TO) * RT.fps * TIME_SCALE
    return f0 + ((f - f0) % PERIOD)


ROOT_OFF = Vector((0.0, 0.0, 0.0))


def map_pt(p, t, pelvis=False):
    if pelvis:
        z = (RT.tgt_pelvis0.z + (SRC_PEL_MEAN - RT.src_pelvis0.z) * RT.k + 0.02
             + (p.z - SRC_PEL_MEAN) * RT.k * BOB)
    else:
        z = ANK + (p.z - SRC_ANK_Z) * RT.k
    return Vector((p.x * RT.k, p.y * RT.k * ALPHA, z)) + ROOT_OFF + Vector((0.0, V * (T_TO - t), 0.0))


RT.sample(src_frame(T_TO))
_a = map_pt(RT.src.pose.bones[RT.map["foot_l"]].head, T_TO)
ROOT_OFF = Vector((TO_ANKLE.x - _a.x, TO_ANKLE.y - _a.y, 0.0))


def fwd_of(name):
    q = P[name].matrix.to_quaternion() @ rig.data.bones[name].matrix_local.to_quaternion().inverted()
    return q @ Vector((0.0, -1.0, 0.0))


def legs_to(targets, poles=None):
    """IK both legs: targets[s] = (ankle, ('world', Wf, Wb) | ('angles', yaw, pitch, toe)). Returns reach errors."""
    err = {}
    fwd = fwd_of("pelvis")
    fwd.z = 0
    fwd.normalize()
    for s in "lr":
        hip, knee = P[f"thigh_{s}"].head.copy(), P[f"calf_{s}"].head.copy()
        kd = knee - hip
        pole = (poles or {}).get(s) or (kd.normalized() * 0.6 + fwd * 0.5 + Vector((0.0, 0.0, 0.0)))
        ank, foot = targets[s]
        err[s] = PO.two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", ank, pole)
        a = P[f"calf_{s}"].tail.copy()
        if foot[0] == "world":
            AN.set_foot_world(rig, s, a, foot[1], foot[2])
        else:
            AN.set_foot(rig, s, a, foot[1], foot[2], foot[3])
    return err


def run_pose(t):
    pz = RT.sample(src_frame(t))
    sp = RT.src.pose.bones
    pz["pelvis"] = map_pt(sp[RT.map["pelvis"]].head, t, pelvis=True)
    AN.apply_pose(rig, pz)
    tg = {s: (map_pt(sp[RT.map[f"foot_{s}"]].head, t), ("world", pz["rot"][f"foot_{s}"], pz["rot"][f"ball_{s}"]))
          for s in "lr"}
    legs_to(tg)
    out = AN.capture(rig)
    out["ank"] = {s: P[f"foot_{s}"].head.copy() for s in "lr"}
    return out


# the run's state just before take-off seeds the delivery curves
SEED_T = [T_TO - 2 / FPS, T_TO - 1 / FPS, T_TO]
seed = {}
for t in SEED_T:
    run_pose(t)
    seed[t] = {
        "pelvis": P["pelvis"].head.copy(),
        "foot_l": AN.foot_state(rig, "l"), "foot_r": AN.foot_state(rig, "r"),
        "hand_r": P["hand_r"].head - P["upperarm_r"].head, "hand_l": P["hand_l"].head - P["upperarm_l"].head,
    }
sp0 = seed[T_TO]
print("TAKE-OFF pelvis", tuple(round(c, 3) for c in sp0["pelvis"]), "| left ankle",
      tuple(round(c, 3) for c in sp0["foot_l"][0]), "yaw/pitch/toe", tuple(round(c, 1) for c in sp0["foot_l"][1:]),
      "| right ankle", tuple(round(c, 3) for c in sp0["foot_r"][0]))

# ------------------------------------------------------------------------------------------------ delivery (keyed)
T_B = T_TO + 0.24                   # back-foot contact (a hop, not the quick's bound)
T_F = T_B + 0.15                    # front-foot contact
T_R = T_F + 0.10                    # release
T1 = T_R + 0.28                     # follow-through: right foot down
T2 = T1 + 0.34                      # left
T3 = T2 + 0.40                      # right
T4 = T3 + 0.45                      # left
T_END = T4 + 0.50
X = X0


def seeded(key, extra):
    return [(t, seed[t][key]) for t in SEED_T] + extra


pelvis = AN.Curve(seeded("pelvis", [
    (T_TO + 0.12, (0.38 + X, 0.5 * (sp0["pelvis"].y + 0.86) + 0.02, PZ + 0.02)),
    (T_B, (0.36 + X, 0.86, PZ - 0.05)),
    (T_B + 0.07, (0.38 + X, 0.63, PZ - 0.10)),
    (T_F, (0.40 + X, 0.40, PZ - 0.13)),
    (T_R, (0.41 + X, 0.14, PZ - 0.11)),
    (T_R + 0.12, (0.43 + X, -0.14, PZ - 0.09)),
    (T1, (0.46 + X, -0.50, PZ - 0.11)),
    (T1 + 0.15, (0.52 + X, -0.84, PZ - 0.075)),
    (T2, (0.58 + X, -1.12, PZ - 0.09)),
    (T2 + 0.17, (0.66 + X, -1.40, PZ - 0.06)),
    (T3, (0.74 + X, -1.68, PZ - 0.07)),
    (T3 + 0.18, (0.81 + X, -1.92, PZ - 0.045)),
    (T4, (0.87 + X, -2.12, PZ - 0.05)),
    (T_END, (0.92 + X, -2.40, PZ - 0.025)),
]), flat_ends=False)
T0 = SEED_T[0]
# very side-on at back-foot contact, then a full pivot through on the front foot
pelvis_rot = AN.Curve([
    (T0, (0, 6, 0)), (T_TO, (-10, 6, 0)), (T_TO + 0.12, (-50, 2, 0)), (T_B, (-78, -4, 3)), (T_F, (-58, 2, 2)),
    (T_R, (-12, 14, -3)), (T_R + 0.12, (25, 18, 0)), (T1, (38, 14, 0)), (T2, (24, 9, 0)), (T3, (14, 6, 0)),
    (T4, (9, 5, 0)), (T_END, (6, 3, 0)),
])
spine_rot = AN.Curve([
    (T0, (0, 5, 0)), (T_TO, (-6, 4, 0)), (T_TO + 0.12, (-24, -4, 0)), (T_B, (-20, -10, -6)), (T_F, (-32, -4, -2)),
    (T_R, (4, 16, 14)), (T_R + 0.12, (20, 24, 6)), (T1, (14, 18, 0)), (T2, (5, 12, 0)), (T3, (0, 8, 0)),
    (T4, (0, 6, 0)), (T_END, (0, 4, 0)),
])


def ankle_flat(x, y):
    return Vector((x, y, ANK))


def ball_of(s, ankle, yaw):
    """Ball (toe joint) position of a flat foot whose ankle is at `ankle`."""
    a0, b0 = AN.foot_vectors(rig, s)
    q, _ = AN.foot_quat(yaw, 0.0)
    return ankle + q @ (b0 - a0)


def seeded_foot(s, extra):
    k = f"foot_{s}"
    return [(t, *seed[t][k]) for t in SEED_T] + extra


# left foot: pushes off into the hop, knee up at BFC, lands at y = 0, planted through release, then the steps
FF = ankle_flat(0.44 + X, 0.0)
FF_BALL = ball_of("l", FF, -5)
L2 = ankle_flat(0.64 + X, -1.42)
L4 = ankle_flat(1.00 + X, -2.38)
left_keys = seeded_foot("l", [
    # (t, ankle, yaw, pitch, toe)
    (T_TO + 0.07, Vector((0.44 + X, TO_ANKLE.y - 0.15, 0.22)), 0, 60, -10),
    (T_TO + 0.15, Vector((0.43 + X, 1.25, 0.34)), -5, 35, 0),
    (T_B, Vector((0.43 + X, 0.74, 0.40)), -10, 20, 0),
    (T_B + 0.07, Vector((0.44 + X, 0.34, 0.24)), -10, -5, 0),
    (T_F - 0.025, Vector((0.44 + X, 0.06, 0.11)), -8, -20, 0),
    (T_F, Vector((0.44 + X, 0.0, ANK + 0.005)), -6, -10, 0),
    (T_F + 0.04, FF, -5, 0, 0),
    (T_R + 0.12, FF, -5, 0, 0),
    (T_R + 0.20, AN.ankle_for_ball(rig, "l", FF_BALL, -5, 35), -5, 35, -35),
    (T1 - 0.04, AN.ankle_for_ball(rig, "l", FF_BALL, -5, 55), -5, 55, -50),
    (T1 + 0.08, Vector((0.52 + X, -0.55, 0.24)), 0, 40, 0),
    (T1 + 0.20, Vector((0.58 + X, -1.00, 0.26)), 0, 18, 0),
    (T2 - 0.02, Vector((0.63 + X, -1.38, 0.11)), 6, -16, 0),
    (T2 + 0.04, L2, 8, 0, 0),
    (T3 - 0.13, L2, 8, 0, 0),
    (T3 - 0.05, AN.ankle_for_ball(rig, "l", ball_of("l", L2, 8), 8, 50), 8, 50, -48),
    (T3 + 0.12, Vector((0.82 + X, -1.95, 0.22)), 10, 25, 0),
    (T4 - 0.02, Vector((0.98 + X, -2.36, 0.09)), 10, -10, 0),
    (T4 + 0.05, L4, 10, 0, 0),
    (T_END, L4, 10, 0, 0),
])
# right foot: comes through in the hop, lands parallel to the crease at BFC, pivots up on the toes, then steps across
BF = ankle_flat(0.30 + X, 0.92)
BF_YAW = -85
BF_BALL = ball_of("r", BF, BF_YAW)
R1 = ankle_flat(0.47 + X, -0.78)
R3 = ankle_flat(0.77 + X, -1.98)
R5 = ankle_flat(0.80 + X, -2.50)
right_keys = seeded_foot("r", [
    (T_TO + 0.08, Vector((0.30 + X, 0.5 * (sp0["foot_r"][0].y + 0.92) + 0.06, 0.26)), -30, 0, 0),
    (T_B - 0.05, Vector((0.30 + X, 1.00, 0.12)), -70, -5, 0),
    (T_B, BF, BF_YAW, 0, 0),
    (T_B + 0.05, BF, BF_YAW, 0, 0),
    (T_F, AN.ankle_for_ball(rig, "r", BF_BALL, BF_YAW, 25), BF_YAW, 25, -25),
    (T_F + 0.05, AN.ankle_for_ball(rig, "r", BF_BALL + Vector((0.0, -0.02, 0.02)), -75, 50), -75, 50, -35),
    (T_R, Vector((0.32 + X, 0.72, 0.22)), -50, 70, 0),
    (T_R + 0.09, Vector((0.36 + X, 0.36, 0.34)), -25, 55, 0),
    (T_R + 0.18, Vector((0.42 + X, -0.18, 0.28)), -5, 25, 0),
    (T1 - 0.02, Vector((0.46 + X, -0.74, 0.11)), 0, -14, 0),
    (T1 + 0.04, R1, 2, 0, 0),
    (T2 - 0.12, R1, 2, 0, 0),
    (T2 - 0.04, AN.ankle_for_ball(rig, "r", ball_of("r", R1, 2), 2, 50), 2, 50, -48),
    (T2 + 0.14, Vector((0.66 + X, -1.45, 0.22)), 8, 25, 0),
    (T3 - 0.02, Vector((0.76 + X, -1.95, 0.10)), 10, -12, 0),
    (T3 + 0.04, R3, 12, 0, 0),
    (T4 - 0.06, R3, 12, 0, 0),
    (T4 + 0.06, AN.ankle_for_ball(rig, "r", ball_of("r", R3, 12), 12, 40), 12, 40, -40),
    (T4 + 0.24, Vector((0.79 + X, -2.30, 0.14)), 12, 12, 0),
    (T4 + 0.42, R5, 12, 0, 0),
    (T_END, R5, 12, 0, 0),
])


def foot_curves(keys):
    return (AN.Curve([(k[0], k[1]) for k in keys], flat_ends=False), AN.Curve([(k[0], k[2]) for k in keys]),
            AN.Curve([(k[0], k[3]) for k in keys]), AN.Curve([(k[0], k[4]) for k in keys]))


FL = foot_curves(left_keys)
FR = foot_curves(right_keys)

# bowling arm: angle around the shoulder (0 down, 90 back, 180 up, 270 forward) in a plane along the pitch whose top
# leans a little to the bowler's right
theta = AN.Curve([
    (T_TO + 0.12, -10), (T_B - 0.04, 10), (T_B, 28), (T_B + 0.07, 62), (T_F, 108), (T_R, 196), (T_R + 0.07, 248),
    (T_R + 0.15, 290), (T_R + 0.27, 325),
])
PLANE_TILT = math.radians(10)
ARM = P["upperarm_r"].length + P["lowerarm_r"].length
U_ARM = Vector((-math.sin(PLANE_TILT), 0.0, math.cos(PLANE_TILT)))
B_ARM = Vector((0.0, 1.0, 0.0))


def arm_dir(th):
    a = math.radians(th)
    return (B_ARM * math.sin(a) - U_ARM * math.cos(a)).normalized(), (B_ARM * math.cos(a) + U_ARM * math.sin(a)).normalized()


def trunk_yaw_q(t):
    return Quaternion(AN.UP, math.radians(pelvis_rot(t)[0] + spine_rot(t)[0]))


# wrist offsets from the shoulders: the run's at take-off, then the gather (given in the trunk's frame and turned with
# it), the front arm's path, and the bowling arm's relaxed follow-through
RUN_R = AN.Curve([(t, seed[t]["hand_r"]) for t in SEED_T])
RUN_L = AN.Curve([(t, seed[t]["hand_l"]) for t in SEED_T])
GATHER_R = Vector((0.20, -0.20, 0.10))      # ball under the chin
GATHER_L = Vector((-0.12, -0.24, 0.06))
front_arm = AN.Curve([
    (T_TO + 0.18, (0.05, -0.22, 0.30)), (T_B, (0.06, -0.38, 0.34)), (T_B + 0.07, (0.12, -0.44, 0.22)),
    (T_F, (0.20, -0.42, 0.06)), (T_R, (0.24, -0.06, -0.26)), (T_R + 0.14, (0.18, 0.18, -0.40)),
    (T1, (0.12, 0.08, -0.48)), (T2, (0.10, -0.08, -0.49)), (T3, (0.10, 0.06, -0.50)), (T4, (0.10, -0.04, -0.51)),
    (T_END, (0.08, 0.0, -0.52)),
])
right_relaxed = AN.Curve([
    (T_R + 0.30, (0.18, -0.16, -0.48)), (T1 + 0.18, (0.04, -0.06, -0.50)), (T2 + 0.05, (-0.08, 0.10, -0.49)),
    (T3, (-0.08, -0.08, -0.50)), (T4, (-0.08, 0.05, -0.51)), (T_END, (-0.07, 0.0, -0.52)),
])
# the spinning fingers: a tight grip, then the flick at release
fingers_r = AN.Curve([(T0, 0.6), (T_R - 0.02, 0.7), (T_R + 0.03, 0.12), (T_R + 0.30, 0.45)])


def w_gather(t):      # 0 run -> 1 gather
    return AN.smooth01((t - (T_TO - 0.08)) / 0.18)


def w_circle(t):      # 0 gather -> 1 bowling circle
    return AN.smooth01((t - (T_TO + 0.10)) / (T_B - 0.02 - (T_TO + 0.10)))


def w_front(t):       # front arm: gather -> keyed path
    return AN.smooth01((t - (T_TO + 0.08)) / 0.14)


def w_after(t):       # bowling arm: circle -> relaxed follow-through
    return AN.smooth01((t - (T_R + 0.14)) / 0.16)


def controls(t, trunk):
    """Controls at time t; trunk = shoulder positions from a trunk-only pass at t."""
    c = {"pelvis": pelvis(t), "pelvis_rot": tuple(pelvis_rot(t)), "spine_rot": tuple(spine_rot(t)), "look": LOOK}
    for s, F in (("l", FL), ("r", FR)):
        c[f"foot_{s}"], c[f"foot_{s}_yaw"], c[f"foot_{s}_pitch"], c[f"toe_{s}"] = F[0](t), F[1](t), F[2](t), F[3](t)
    qy = trunk_yaw_q(t)
    sh_r, sh_l = trunk["upperarm_r"], trunk["upperarm_l"]
    # --- bowling arm
    pre = RUN_R(t).lerp(qy @ GATHER_R, w_gather(t))
    A, M = arm_dir(theta(t))
    wcl = w_circle(t)
    off = pre.lerp(A * (ARM * 0.985), wcl)
    # swing the hand out to the side on its way from the chin to the bottom of the circle, clear of the ribs
    off += (qy @ Vector((-1.0, 0.0, 0.0))) * (0.16 * math.sin(math.pi * wcl))
    off = off.lerp(right_relaxed(t), w_after(t))
    c["hand_r"] = sh_r + off
    wc = wcl * (1 - w_after(t))
    D_circ = -M
    F_pre = (qy @ Vector((0.35, -0.25, 1.0))).normalized()
    D_pre = (qy @ Vector((0.0, 1.0, 0.25))).normalized()
    F = F_pre.lerp(A, wc).lerp(off.normalized(), w_after(t))
    D = D_pre.lerp(D_circ, wc).lerp(qy @ Vector((0.0, -1.0, 0.0)), w_after(t))
    c["hand_r_frame"] = (F, D)
    c["elbow_r"] = (Vector((-1.0, 0.3, -0.6)).lerp(D_circ, wc)).normalized()
    c["clav_r"] = 18.0 * max(0.0, math.sin(math.radians(theta(t)) / 2)) * wc
    # --- front arm
    pre_l = RUN_L(t).lerp(qy @ GATHER_L, w_gather(t))
    off_l = pre_l.lerp(front_arm(t), w_front(t))
    c["hand_l"] = sh_l + off_l
    c["elbow_l"] = Vector((0.7, 0.3, -0.6)).normalized()
    c["clav_l"] = 12.0 * max(0.0, min(1.0, (off_l.z + 0.1) / 0.5))
    c["fingers_r"] = fingers_r(t)
    c["thumb_r"] = (0.35, 0.6, 0.5)
    c["fingers_l"] = 0.45
    return c


def trunk_at(t):
    PO._reset_pose(rig)
    qp = AN.ypr(*pelvis_rot(t))
    PO.rotate_world(rig, "pelvis", qp)
    PO.translate_world(rig, "pelvis", pelvis(t) - P["pelvis"].head)
    Xp, Yp, Zp = AN._trunk_axes(qp)
    sy, sp, sr = (math.radians(a) for a in spine_rot(t))
    for n, f in AN.SPINE_SHARE:
        PO.rotate_world(rig, n, Quaternion(Zp, sy * f) @ Quaternion(Xp, sp * f) @ Quaternion(Yp, sr * f))
    return {"upperarm_r": P["upperarm_r"].head.copy(), "upperarm_l": P["upperarm_l"].head.copy()}


ERR = []


def keyed_pose(t):
    tr = trunk_at(t)
    e = AN.solve(rig, controls(t, tr))
    ERR.append((t, e))
    return AN.capture(rig)


def keyed_feet(t):
    return {s: (F[0](t), ("angles", F[1](t), F[2](t), F[3](t))) for s, F in (("l", FL), ("r", FR))}


# ------------------------------------------------------------------------------------------------ bake
N = int(round(T_END * FPS)) + 1
B0, B1 = T_TO - 0.07, T_TO + 0.07           # cross-fade from the run to the keyed delivery
poses = []
for i in range(N):
    t = i / FPS
    if t < B0:
        pz = run_pose(t)
        pz.pop("ank")
        poses.append(pz)
        continue
    kp = keyed_pose(t)
    if t < B1:
        rp = run_pose(t)
        w = AN.smooth01((t - B0) / (B1 - B0))
        AN.apply_pose(rig, AN.blend(rp, kp, w))
        if t < T_TO:   # the run's feet until the left toe leaves the turf, then the keyed paths
            tg = {s: (rp["ank"][s], ("world", rp["rot"][f"foot_{s}"], rp["rot"][f"ball_{s}"])) for s in "lr"}
        else:
            tg = keyed_feet(t)
        legs_to(tg)
        pz = AN.capture(rig)
    else:
        pz = kp
    poses.append(pz)
RT.cleanup()
act = AN.bake(rig, "bowl", poses)
for m in meshes:
    m.hide_viewport = False
worst = {}
for t, e in ERR:
    for k, v in e.items():
        if v > worst.get(k, (0, 0))[0]:
            worst[k] = (v, t)
print("IK reach misses (m, at t):", {k: (round(v, 3), round(t, 2)) for k, (v, t) in worst.items()})
print(f"BOWL {N} frames ({T_END:.2f}s @ {FPS}fps): take-off {T_TO:.2f} BFC {T_B:.2f} FFC {T_F:.2f} release {T_R:.2f}")

# ball socket in the right hand, then the release point in the clip
PO._reset_pose(rig)
H, F, Lh, D = PO.posed_hand_frame(rig, "r")
sock = bpy.data.objects.new("ball_socket", None)
sc.collection.objects.link(sock)
sock.parent = rig
sock.parent_type = "BONE"
sock.parent_bone = "hand_r"
AN.upd()
sock.matrix_world = Matrix.Translation(rig.matrix_world @ (H + F * 0.105 - D * 0.032))
AN.upd()


def socket_at(t):
    f = 1 + t * FPS
    sc.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    return rig.matrix_world.inverted() @ sock.matrix_world.translation


for name, tt in (("take-off", T_TO), ("BFC", T_B), ("FFC", T_F), ("release", T_R), ("T1", T1)):
    socket_at(tt)
    fs, fp = fwd_of("spine_03"), fwd_of("pelvis")
    print(f"  {name:8s} chest faces ({fs.x:+.2f},{fs.y:+.2f},{fs.z:+.2f}) yaw {math.degrees(math.atan2(fs.x, -fs.y)):+.0f}"
          f" | pelvis yaw {math.degrees(math.atan2(fp.x, -fp.y)):+.0f} | head {tuple(round(c, 2) for c in P['head'].head)}"
          f" | hand_r {tuple(round(c, 2) for c in P['hand_r'].head)}")
rel = socket_at(T_R)
vel = (socket_at(T_R + 0.5 / FPS) - socket_at(T_R - 0.5 / FPS)) * FPS
print(f"RELEASE at {tuple(round(c, 3) for c in rel)} (armature space), hand speed {vel.length:.1f} m/s")

# ---- the appeal: branched from the follow-through as the left foot lands (the runtime cross-fades 'bowl' into it)
import ucb.clips as K
import ucb.appeal as AP
for m in (K, AP):
    importlib.reload(m)
T_AP = T2 + 0.06
for mm in meshes:
    mm.hide_viewport = True
act_ap = K.bake_clip(rig, "appeal", AP.bowler_appeal(rig, controls(T_AP, trunk_at(T_AP)), ANK, ARM), AP.S_END)
# ---- the kick, after a wrong not-out (the user's list, 22 December 2026: "for bowler he should kick in air"): from
# the end of the appeal, facing the umpire
import ucb.react as R
importlib.reload(R)
C_AP_END = AP.bowler_appeal(rig, controls(T_AP, trunk_at(T_AP)), ANK, ARM)(AP.S_END)
act_kick = K.bake_clip(rig, "kick", R.kick(rig, K.Body(rig), meshes, C_AP_END, AP.UMPIRE), R.K_END)
for mm in meshes:
    mm.hide_viewport = False
rig.animation_data.action = act
meta = {
    "fps": FPS,
    "clips": {"bowl": {"duration": (N - 1) / FPS, "takeoff": T_TO, "bfc": T_B, "ffc": T_F, "release": T_R,
                       "release_pos": [round(c, 4) for c in rel], "approach_speed": V},
              "appeal": {"duration": AP.S_END, "branch": round(T_AP, 4), "up": AP.S_UP, "down": AP.S_DOWN},
              "kick": {"duration": R.K_END, "from": "appeal"}},
    "frame": "armature space: forward -Y, left +X; front ankle lands at y=0",
}
if EXPORT:
    out = os.path.join(C.PUBLIC, "players", "spinner.glb")
    EX.export_glb(rig, meshes + [sock], out, animations=True)
    with open(os.path.join(C.PUBLIC, "players", "spinner.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print("wrote spinner.json")
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "spinner_anim.blend"))

if "--sheet-kick" in argv:
    pe = Vector(C_AP_END["pelvis"])
    shots = []
    for i, t in enumerate((0.0, 0.3, 0.52, 0.62, 0.74, 0.84, 0.95, 1.12, 1.4, 1.8, 2.3)):
        shots.append((act_kick, t, f"a_front_{i:02d}", (pe + Vector((1.6, 4.6, 0.45)), pe + Vector((0.0, 0.2, 0.05)), 34)))
        shots.append((act_kick, t, f"b_side_{i:02d}", (pe + Vector((-4.8, 0.6, 0.35)), pe + Vector((0.0, 0.3, 0.05)), 34)))
    out_dir = os.path.join("D:/Tools/tmp/anim", "spinner_kick")
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
    for mm in meshes:
        mm.hide_viewport = False
    R.sheet(rig, meshes, shots, out_dir)

# ------------------------------------------------------------------------------------------------ contact sheet
if SHEET:
    out_dir = os.path.join("D:/Tools/tmp/anim", "spin")
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
    # turf with the creases and the bowler's stumps for reference
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    turf = bpy.context.object
    turf.scale = (14, 40, 1)
    mt = bpy.data.materials.new("turf")
    turf.data.materials.append(mt)
    mw = bpy.data.materials.new("paint")
    for y, half in ((-0.11, 1.83), (1.11, 1.32)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, y, 0.0))
        o = bpy.context.object
        o.scale = (2 * half, 0.05, 0.004)
        o.data.materials.append(mw)
    for x in (-0.0953, 0.0, 0.0953):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.018, depth=0.711, location=(x, 1.11, 0.3555))
        bpy.context.object.data.materials.append(mw)
    cams = {
        "side": ((9.0, 0.6, 1.3), (0.4, 0.6, 1.0), 34),
        "front": ((-1.2, -8.5, 1.7), (0.4, 0.8, 1.1), 34),
        "umpire": ((-0.25, 4.8, 2.3), (0.0, -19.0, 0.40), 40),
    }
    # Workbench and EEVEE need a GPU context, which headless Blender doesn't get here: Cycles on the CPU
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.render.film_transparent = False
    sc.render.resolution_x, sc.render.resolution_y = 300, 400
    sc.render.resolution_percentage = 100
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.55, 0.65, 0.8, 1)
    bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), 0, math.radians(150))
    sc.collection.objects.link(sun)
    for mat, col in ((mt, (0.12, 0.3, 0.08, 1)), (mw, (0.9, 0.9, 0.9, 1))):
        mat.use_nodes = True
        mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = col
    times = [T_TO - 0.30, T_TO - 0.10, T_TO, T_TO + 0.08, T_TO + 0.16, T_B, T_B + 0.07, T_F, T_F + 0.05, T_R,
             T_R + 0.05, T_R + 0.12, T_R + 0.20, T1, T2, T3]
    only = next((a.split("=")[1].split(",") for a in argv if a.startswith("--cams=")), list(cams))
    for name, (loc, tgt, fov) in cams.items():
        if name not in only:
            continue
        cd = bpy.data.cameras.new(name)
        cd.sensor_fit = "VERTICAL"
        cd.angle_y = math.radians(fov)
        cam = bpy.data.objects.new(name, cd)
        sc.collection.objects.link(cam)
        cam.location = loc
        d = Vector(tgt) - Vector(loc)
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        sc.camera = cam
        for k, t in enumerate(times):
            f = 1 + t * FPS
            sc.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
            sc.render.filepath = os.path.join(out_dir, f"{name}_{k:02d}.png")
            bpy.ops.render.render(write_still=True)
    with open(os.path.join(out_dir, "times.json"), "w") as f:
        json.dump([round(t, 3) for t in times], f)
    print("SHEET frames in", out_dir)
