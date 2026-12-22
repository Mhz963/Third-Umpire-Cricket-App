"""Batter clips: 'stance' (kept from build_player) and 'defence', a right-hander's forward defensive push that the ball
beats to hit the front pad: trigger, backlift, front-foot stride, the bat coming down beside the pad, impact, hold.

The bat stays rigid in the top (left) hand, as it is attached in the game (bat_socket under hand_l), and the bottom hand
keeps its grip on the handle: both hands are placed from the bat's path every frame.

Armature space: the batter faces -Y (the off side), the bowler is at +X, the front (left) foot steps towards +X.

blender -b --python tools/blender/anim_batter.py -- [--sheet] [--no-export]"""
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

bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "art", "batter.blend"))
sc = bpy.context.scene
sc.render.fps = FPS
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig]
sock = bpy.data.objects["bat_socket"]
P = rig.pose.bones
stance_act = bpy.data.actions["stance"]
rig.animation_data.action = stance_act
sc.frame_set(1)
for p in P:
    p.rotation_mode = "QUATERNION"
STANCE = AN.capture(rig)
M_BAT0 = rig.matrix_world.inverted() @ sock.matrix_world
G = {s: M_BAT0.inverted() @ P[f"hand_{s}"].matrix for s in "lr"}          # each hand in the bat's frame
GC0 = 0.5 * (P["hand_l"].head + P["hand_r"].head)
GC_LOCAL = M_BAT0.inverted() @ GC0                                         # grip centre in the bat's frame
FA0, FYAW0, _p, _t = AN.foot_state(rig, "l")
BA0, BYAW0, _p, _t = AN.foot_state(rig, "r")
PEL0 = P["pelvis"].head.copy()
rig.animation_data.action = None
for m in meshes:
    m.hide_viewport = True
ANK = FA0.z

# ------------------------------------------------------------------------------------------------ timing
T_BL = 0.20        # backlift starts
T_LIFT = 0.40      # front foot lifts
T_LAND = 0.70      # front heel lands
T_IMP = 0.80       # ball hits the pad
T_END = 1.80
FFA = FA0 + Vector((0.47, -0.12, 0.0))     # front ankle after the stride
F_YAW = 40.0

pelvis_d = AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.36, (-0.03, 0.01, 0.0)), (0.55, (0.08, -0.02, -0.03)),
                     (T_LAND, (0.24, -0.06, -0.09)), (T_IMP, (0.30, -0.07, -0.12)), (T_IMP + 0.06, (0.29, -0.065, -0.12)),
                     (1.25, (0.29, -0.07, -0.115)), (T_END, (0.26, -0.065, -0.09))])
pelvis_yaw = AN.Curve([(0.0, 0.0), (T_BL, 0.0), (0.40, -3.0), (T_LAND, 4.0), (T_IMP, 6.0), (T_END, 4.0)])
spine = AN.Curve([   # (yaw, pitch, roll) deg; + roll leans towards the bowler
    (0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.40, (-4, -2, -3)), (0.60, (2, 3, 14)), (T_IMP, (4, 6, 34)),
    (1.25, (4, 6, 33)), (T_END, (3, 4, 28))])
front = [   # (t, ankle, yaw, pitch, toe)
    (0.0, FA0, FYAW0, 0, 0), (T_LIFT, FA0, FYAW0, 0, 0),
    (0.48, FA0 + Vector((0.10, -0.03, 0.08)), 24, 12, 0),
    (0.60, FA0 + Vector((0.32, -0.09, 0.09)), 34, 0, 0),
    (T_LAND, FFA + Vector((0.0, 0.0, 0.035)), 38, -14, 0),
    (T_LAND + 0.06, FFA, F_YAW, 0, 0), (T_END, FFA, F_YAW, 0, 0),
]
BALL_B = BA0 + (AN.foot_quat(BYAW0, 0)[0] @ (AN.foot_vectors(rig, "r")[1] - AN.foot_vectors(rig, "r")[0]))
back = [
    (0.0, BA0, BYAW0, 0, 0), (0.62, BA0, BYAW0, 0, 0),
    (T_IMP, AN.ankle_for_ball(rig, "r", BALL_B, BYAW0, 16), BYAW0, 16, -16),
    (T_END, AN.ankle_for_ball(rig, "r", BALL_B, BYAW0, 10), BYAW0, 10, -10),
]
FRONT = [AN.Curve([(k[0], k[i]) for k in front]) for i in range(1, 5)]
BACK = [AN.Curve([(k[0], k[i]) for k in back]) for i in range(1, 5)]

# bat: handle direction and face direction keys, and the grip centre's path
HD0 = (M_BAT0.to_3x3() @ Vector((0, 0, 1))).normalized()
FACE0 = -(M_BAT0.to_3x3() @ Vector((0, 1, 0))).normalized()
TOE_I = FFA + Vector((0.03, -0.24, -ANK + 0.05))       # bat toe at impact: beside the front pad, off side
HD_I = Vector((0.26, -0.04, 0.96)).normalized()        # handle ahead of the blade
D_GC = GC_LOCAL.z                                       # grip centre's distance up the handle from the toe
GC_I = TOE_I + HD_I * D_GC
bat_hd = AN.Curve([(0.0, HD0), (T_BL, HD0), (0.46, (0.80, -0.12, -0.58)), (0.62, (0.42, -0.10, 0.90)),
                   (T_IMP, HD_I), (1.25, HD_I), (T_END, (0.22, -0.04, 0.97))])
bat_face = AN.Curve([(0.0, FACE0), (T_BL, FACE0), (0.46, (0.15, -0.95, 0.10)), (0.62, (0.70, -0.70, -0.15)),
                     (T_IMP, (0.95, -0.12, -0.35)), (1.25, (0.95, -0.12, -0.35)), (T_END, (0.97, -0.20, -0.10))])
grip = AN.Curve([(0.0, GC0), (T_BL, GC0), (0.46, GC0 + Vector((-0.12, 0.06, 0.20))),
                 (0.62, GC0.lerp(GC_I, 0.55) + Vector((0.0, 0.0, 0.10))), (T_IMP, GC_I),
                 (1.25, GC_I + Vector((0.0, 0.0, 0.01))), (T_END, GC_I + Vector((-0.06, 0.02, 0.07)))])


def bat_matrix(t, cv=None):
    cv = cv or DEF
    hd = cv["bat_hd"](t).normalized()
    face = cv["bat_face"](t)
    face = (face - hd * face.dot(hd)).normalized()
    Y = -face
    X = Y.cross(hd)
    M = Matrix((X, Y, hd)).transposed().to_4x4()
    M.translation = cv["grip"](t) - M.to_3x3() @ GC_LOCAL
    return M


look = AN.Curve([(0.0, (17.5, -0.6, 2.0)), (0.50, (17.0, -0.6, 1.9)), (0.62, (7.0, -0.35, 0.2)),
                 (T_IMP - 0.04, FFA + Vector((0.6, -0.15, 0.1))), (T_IMP + 0.1, FFA + Vector((0.25, -0.18, 0.1))),
                 (1.30, FFA + Vector((0.3, -0.2, 0.05))), (T_END, (17.0, -0.4, 1.7))])
POLES = {"l": Vector((1.0, -0.5, 0.5)), "r": Vector((-0.3, -0.3, -0.9))}
ARM = {s: rig.data.bones[f"upperarm_{s}"].length + rig.data.bones[f"lowerarm_{s}"].length for s in "lr"}
DEF = {"pelvis_d": pelvis_d, "pelvis_yaw": pelvis_yaw, "spine": spine, "FRONT": FRONT, "BACK": BACK,
       "bat_hd": bat_hd, "bat_face": bat_face, "grip": grip, "look": look, "poles": POLES, "clamp": True}


def batter_pose(t, cv=None):
    cv = cv or DEF
    AN.apply_pose(rig, STANCE)
    yaw = math.radians(cv["pelvis_yaw"](t))
    PO.rotate_world(rig, "pelvis", Quaternion(AN.UP, yaw))
    PO.translate_world(rig, "pelvis", cv["pelvis_d"](t))
    sy, sp, sr = (math.radians(a) for a in cv["spine"](t))
    q = (Quaternion(AN.UP, sy) @ Quaternion(Vector((1, 0, 0)), sp) @ Quaternion(Vector((0, -1, 0)), -sr))
    for n, f in AN.SPINE_SHARE:
        PO.rotate_world(rig, n, Quaternion().slerp(q, f))
    err = {}
    for s, F in (("l", cv["FRONT"]), ("r", cv["BACK"])):
        ank = F[0](t)
        fwd = Quaternion(AN.UP, math.radians(F[1](t))) @ Vector((0.0, -1.0, 0.0))
        err[f"foot_{s}"] = PO.two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", ank, fwd + Vector((0.0, 0.0, 0.1)))
        AN.set_foot(rig, s, P[f"calf_{s}"].tail.copy(), F[1](t), F[2](t), F[3](t))
    PO.aim_head(rig, cv["look"](t) - P["head"].head, neck_share=0.45)
    MB = bat_matrix(t, cv)
    for s in "lr":
        # reaching: the shoulder girdle comes forward (and up) before the arm runs out of length
        sh = P[f"upperarm_{s}"].head.copy()
        h = (MB @ G[s]).translation
        deficit = (h - sh).length - ARM[s] * 0.97
        if deficit > 0.0:
            c0 = P[f"clavicle_{s}"].head.copy()
            axis = (sh - c0).cross(h - c0)
            if axis.length > 1e-6:
                ang = min(math.radians(24.0), deficit / max((sh - c0).length, 1e-3))
                PO.rotate_world(rig, f"clavicle_{s}", Quaternion(axis.normalized(), ang))
    if cv.get("clamp"):
        # keep both hands within reach: slide the bat (not its angle) towards the shoulders when a target is too far
        T0 = MB.translation.copy()
        for _ in range(6):
            moved = False
            for s in "lr":
                sh = P[f"upperarm_{s}"].head
                h = (MB @ G[s]).translation
                d = h - sh
                if d.length > ARM[s] * 0.985:
                    MB.translation += sh + d.normalized() * ARM[s] * 0.985 - h
                    moved = True
            if not moved:
                break
        err["clamp"] = (MB.translation - T0).length
    for s in "lr":
        MH = MB @ G[s]
        pole = cv["poles"][s](t) if callable(cv["poles"][s]) else cv["poles"][s]
        err[f"hand_{s}"] = PO.two_bone_ik(rig, f"upperarm_{s}", f"lowerarm_{s}", MH.translation, pole)
        Rt = MH.to_quaternion()
        R = Rt @ P[f"hand_{s}"].matrix.to_quaternion().inverted()
        A = (P[f"lowerarm_{s}"].tail - P[f"lowerarm_{s}"].head).normalized()
        axis, ang = R.to_axis_angle()
        PO.rotate_world(rig, f"lowerarm_{s}", Quaternion(A, axis.dot(A) * ang * 0.5))
        R = Rt @ P[f"hand_{s}"].matrix.to_quaternion().inverted()
        PO.rotate_world(rig, f"hand_{s}", R)
    return err


N = int(round(T_END * FPS)) + 1
poses, worst = [], {}
for i in range(N):
    t = i / FPS
    e = batter_pose(t)
    if abs(t - T_IMP) < 1e-6:
        print("at impact:", {k: round(v, 3) for k, v in e.items()})
    for k, v in e.items():
        if v > worst.get(k, (0, 0))[0]:
            worst[k] = (v, t)
    poses.append(AN.capture(rig))
print("IK reach misses (m, at t):", {k: (round(v, 3), round(t, 2)) for k, (v, t) in worst.items()})
act = AN.bake(rig, "defence", poses)

# ------------------------------------------------------------------------------------------------ drive
# Front-foot cover drive: a full backlift, a longer stride, the bat swings down the line, meets the ball beside and
# just ahead of the front pad (D_IMP, same moment as the defence's impact) and finishes high over the left shoulder.
D_LAND, D_IMP, D_END = 0.68, 0.80, 1.90
FFA_D = FA0 + Vector((0.53, -0.15, 0.0))
d_front = [
    (0.0, FA0, FYAW0, 0, 0), (T_LIFT, FA0, FYAW0, 0, 0),
    (0.48, FA0 + Vector((0.12, -0.04, 0.09)), 24, 12, 0),
    (0.60, FA0 + Vector((0.36, -0.11, 0.10)), 34, 0, 0),
    (D_LAND, FFA_D + Vector((0.0, 0.0, 0.035)), 38, -14, 0),
    (D_LAND + 0.06, FFA_D, 42, 0, 0), (D_END, FFA_D, 42, 0, 0),
]
d_back = [
    (0.0, BA0, BYAW0, 0, 0), (0.64, BA0, BYAW0, 0, 0),
    (D_IMP, AN.ankle_for_ball(rig, "r", BALL_B, BYAW0, 24), BYAW0, 24, -24),
    (1.15, AN.ankle_for_ball(rig, "r", BALL_B, BYAW0 + 25, 40), BYAW0 + 25, 40, -40),
    (D_END, AN.ankle_for_ball(rig, "r", BALL_B, BYAW0 + 25, 36), BYAW0 + 25, 36, -36),
]
TOE_C = FFA_D + Vector((0.04, -0.25, -ANK + 0.06))       # bat toe at contact: beside the front pad, off side


# The bat swings in one vertical plane along the line of the ball (FW, a touch towards cover). th is the bat's angle
# in that plane: 0 toe straight down, + toe back towards the keeper (backlift), - toe forward and up (follow-through).
# ph rolls the face about the handle: - opens it towards point, as at the top of the backlift.
FW = Vector((1.0, -0.20, 0.0)).normalized()
UPV = Vector((0.0, 0.0, 1.0))
th_k = AN.Curve([(0.0, 14.8), (T_BL, 14.8), (0.30, 45.0), (0.45, 110.0), (0.58, 150.0), (0.64, 146.0), (0.72, 80.0),
                 (D_IMP, 8.0), (0.88, -60.0), (0.98, -140.0), (1.10, -176.0), (1.40, -181.0), (D_END, -177.0)])
ph_k = AN.Curve([(0.0, -16.0), (T_BL, -16.0), (0.45, -55.0), (0.62, -60.0), (0.72, -28.0), (D_IMP, 0.0),
                 (0.95, -5.0), (1.20, -12.0), (D_END, -12.0)])


def swing_vecs(t):
    th, ph = math.radians(th_k(t)), math.radians(ph_k(t))
    hd = math.sin(th) * FW + math.cos(th) * UPV
    face = math.cos(th) * FW - math.sin(th) * UPV
    return hd, face * math.cos(ph) + hd.cross(face) * math.sin(ph)


def frame3(hd, face):
    face = (face - hd * face.dot(hd)).normalized()
    Y = -face
    return Matrix((Y.cross(hd), Y, hd)).transposed()


R_FIX = frame3(HD0, FACE0).to_quaternion() @ frame3(*swing_vecs(0.0)).to_quaternion().inverted()


def smooth(t, a, b):
    x = min(1.0, max(0.0, (t - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)


def drive_bat(t):
    """Swing vectors, with the stance's small offset from the swing plane faded out as the backlift starts."""
    q = Quaternion().slerp(R_FIX, 1.0 - smooth(t, T_BL, 0.45))
    hd, face = swing_vecs(t)
    return q @ hd, q @ face


hd_c, _f = swing_vecs(D_IMP)
GRIP_C = TOE_C + hd_c * D_GC
DRV = {
    "pelvis_d": AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.40, (-0.04, 0.01, 0.0)), (0.56, (0.08, -0.02, -0.03)),
                          (D_LAND, (0.27, -0.06, -0.09)), (D_IMP, (0.35, -0.07, -0.11)), (1.15, (0.40, -0.08, -0.08)),
                          (D_END, (0.38, -0.07, -0.06))]),
    "pelvis_yaw": AN.Curve([(0.0, 0.0), (T_BL, 0.0), (0.45, -6.0), (D_LAND, 2.0), (D_IMP, 8.0), (1.15, 18.0),
                            (D_END, 16.0)]),
    "spine": AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.50, (-10, -3, -4)), (0.62, (-4, 2, 12)),
                       (D_IMP, (4, 8, 26)), (1.0, (14, 2, 20)), (1.15, (22, -4, 12)), (D_END, (20, -3, 10))]),
    "FRONT": [AN.Curve([(k[0], k[i]) for k in d_front]) for i in range(1, 5)],
    "BACK": [AN.Curve([(k[0], k[i]) for k in d_back]) for i in range(1, 5)],
    "grip": AN.Curve([(0.0, GC0), (T_BL, GC0), (0.30, GC0 + Vector((-0.05, 0.03, 0.07))), (0.45, (-0.04, -0.22, 1.02)),
                      (0.58, (0.00, -0.30, 1.14)), (0.64, (0.04, -0.31, 1.15)), (0.72, (0.40, -0.38, 1.02)),
                      (D_IMP, GRIP_C), (0.88, (1.00, -0.48, 1.02)), (0.98, (0.95, -0.45, 1.30)),
                      (1.10, (0.80, -0.42, 1.50)), (1.40, (0.78, -0.40, 1.52)), (D_END, (0.76, -0.38, 1.48))]),
    "bat_hd": lambda t: drive_bat(t)[0],
    "bat_face": lambda t: drive_bat(t)[1],
    "look": AN.Curve([(0.0, (17.5, -0.6, 2.0)), (0.50, (17.0, -0.6, 1.9)), (0.62, (7.0, -0.35, 0.2)),
                      (D_IMP - 0.04, TOE_C + Vector((0.35, -0.05, 0.12))), (D_IMP + 0.1, TOE_C + Vector((0.6, -0.6, 0.15))),
                      (1.2, (14.0, -14.0, 1.2)), (D_END, (20.0, -22.0, 2.0))]),
    "poles": {"l": AN.Curve([(0.0, POLES["l"]), (0.9, POLES["l"]), (1.15, (0.6, -0.6, -0.6)), (D_END, (0.6, -0.6, -0.6))]),
              "r": AN.Curve([(0.0, POLES["r"]), (0.9, POLES["r"]), (1.15, (-0.5, -0.8, -0.3)), (D_END, (-0.5, -0.8, -0.3))])},
    "clamp": True,
}
poses, worst = [], {}
for i in range(int(round(D_END * FPS)) + 1):
    t = i / FPS
    e = batter_pose(t, DRV)
    if abs(t - D_IMP) < 1e-6:
        print("DRIVE at contact:", {k: round(v, 3) for k, v in e.items()},
              "toe", tuple(round(c, 3) for c in (rig.matrix_world.inverted() @ sock.matrix_world).translation)
              if False else "")
    for k, v in e.items():
        if v > worst.get(k, (0, 0))[0]:
            worst[k] = (v, t)
    poses.append(AN.capture(rig))
print("DRIVE IK reach misses (m, at t):", {k: (round(v, 3), round(t, 2)) for k, (v, t) in worst.items() if v > 0.004})
act_drive = AN.bake(rig, "drive", poses)

# ------------------------------------------------------------------------------------------------ running
# Between the wickets, the bat carried in the top (left) hand. Running is towards -Y in this frame (the runtime turns
# the root to the pitch). 'backup' (the non-striker walking out as the ball is bowled) and 'run' are in place: the root
# moves at their meta speed. 'slide' is the last strides into the crease with the root standing still: the body moves
# forward at the run speed inside the clip, drops, the arm reaches and the bat's toe slides along the turf.
import ucb.clips as K
importlib.reload(K)
rig.animation_data.action = None
b = K.Body(rig)
RT = AN.Retarget(rig, os.path.join(ROOT, "art", "src", "quaternius", "UAL1_Standard.glb"))
TOE_H = G["l"].inverted().translation         # the bat's toe in the left hand's frame
TOE_DIR_H = TOE_H.normalized()
L_TOE = TOE_H.length
FINGERS_L = [n.name for n in rig.data.bones["hand_l"].children_recursive]
AN.apply_pose(rig, STANCE)
GRIP_ROT = {n: P[n].rotation_quaternion.copy() for n in FINGERS_L}
CLAV_L = P["clavicle_l"].rotation_quaternion.copy()
RUN_META = {}


def hold_bat(H, u, pole):
    """Left wrist at H, the bat's toe in direction u; the hand rolled so the wrist is as straight as the grip allows."""
    for n in FINGERS_L:
        P[n].rotation_quaternion = GRIP_ROT[n]
    AN.upd()
    err = PO.two_bone_ik(rig, "upperarm_l", "lowerarm_l", H, pole)
    a = (P["hand_l"].head - P["lowerarm_l"].head).normalized()
    W = TOE_DIR_H.rotation_difference(u)
    y = W @ Vector((0.0, 1.0, 0.0))
    y_p, a_p = y - u * y.dot(u), a - u * a.dot(u)
    if y_p.length > 1e-6 and a_p.length > 1e-6:
        ang = y_p.angle(a_p)
        W = Quaternion(u, ang if y_p.cross(a_p).dot(u) >= 0 else -ang) @ W
    R = W @ P["hand_l"].matrix.to_quaternion().inverted()
    A = (P["lowerarm_l"].tail - P["lowerarm_l"].head).normalized()
    axis, ang = R.to_axis_angle()
    PO.rotate_world(rig, "lowerarm_l", Quaternion(A, axis.dot(A) * ang * 0.5))
    PO.rotate_world(rig, "hand_l", W @ P["hand_l"].matrix.to_quaternion().inverted())
    return err


def toe_at(H, height, dx=0.03):
    """Direction from the wrist H that puts the bat's toe `height` above the turf, ahead of the hand."""
    dz = max(0.0, H.z - (b.ground + height))
    fwd = math.sqrt(max(0.0, L_TOE * L_TOE - dz * dz - dx * dx))
    return Vector((dx, -fwd, -dz)).normalized()


DEBUG_REACH = "--debug-reach" in argv
REACH_BEND = 45.0     # deg between the arm's line and the bat's: the grip's neutral is ~30, a little wrist cock


def reach_point(S, dx=0.15, bend=REACH_BEND):
    """Where the toe meets the turf with the elbow a little bent (slack for the stride's bob) and the bat `bend` deg
    off the arm's line."""
    r = 0.85 * ARM["l"]
    d = math.sqrt(r * r + L_TOE * L_TOE + 2 * r * L_TOE * math.cos(math.radians(bend)))
    hs = S.z - b.ground
    fy = math.sqrt(max(0.04, d * d - hs * hs - dx * dx))
    return Vector((S.x + dx, S.y - fy, b.ground))


def reach(S, T=None):
    """Wrist and toe direction for the bat's toe at T (default: reach_point), the arm on the steep side of the line."""
    T = reach_point(S) if T is None else T.copy()
    d = (T - S).length
    cb = L_TOE * math.cos(math.radians(REACH_BEND))
    r = -cb + math.sqrt(max(0.0, cb * cb - L_TOE * L_TOE + d * d))      # arm length that keeps the bend
    r = max(0.55 * ARM["l"], min(0.97 * ARM["l"], r))
    if DEBUG_REACH:
        print(f"REACH S {tuple(round(c, 3) for c in S)} T {tuple(round(c, 3) for c in T)} d {d:.3f} r {r:.3f} max {r + L_TOE:.3f}")
    if d > r + L_TOE - 0.005:
        T = S + (T - S) * ((r + L_TOE - 0.005) / d)
        d = r + L_TOE - 0.005
    e1 = (T - S) / d
    dn = Vector((0.0, 0.0, -1.0))
    e2 = (dn - e1 * dn.dot(e1)).normalized()
    ca = max(-1.0, min(1.0, (r * r + d * d - L_TOE * L_TOE) / (2 * r * d)))
    H = S + e1 * (r * ca) + e2 * (r * math.sqrt(1.0 - ca * ca))
    return H, (T - H).normalized()


def arm_swing(src, n=24):
    """The source's left-hand swing (+1 forward .. -1 back) through the cycle, to keep the bat arm in rhythm."""
    f0, f1 = (float(x) for x in RT.use(src).frame_range)
    ys = []
    for i in range(n):
        AN.apply_pose(rig, RT.sample(f0 + (f1 - f0) * i / n))
        ys.append(P["hand_l"].head.y - P["upperarm_l"].head.y)
    mid, amp = 0.5 * (max(ys) + min(ys)), max(1e-3, 0.5 * (max(ys) - min(ys)))
    vals = [-(y - mid) / amp for y in ys]
    return lambda ph: vals[int(ph * n) % n] + (vals[(int(ph * n) + 1) % n] - vals[int(ph * n) % n]) * (ph * n % 1.0)


def src_speed(src):
    _p, sl, _z, _y = RT.foot_contacts(src, "l")
    _p, sr, _z, _y = RT.foot_contacts(src, "r")
    return abs(0.5 * (sl + sr)) * RT.k


BOB = {}            # source -> (mean pelvis height, damping of the bob)
SLIDE_LEAN = 50.0   # deg the trunk leans forward when down for the slide


def runner_pose(src, ph, swing, t=None, low=0.0, w=0.0, fwd=0.0, carry=35.0, toe=None):
    """One frame: the source cycle at phase ph, the body lowered and bent by `low`, the bat arm blended from the
    carry to the reach by `w`, everything moved `fwd` metres forward (-Y)."""
    f0, f1 = (float(x) for x in RT.frames)
    z_mean, damp = BOB[src]
    pz = K.sample_damped(rig, RT, f0 + (f1 - f0) * ph, z_mean, damp, z_shift=0.15 * low, fwd=fwd)
    if low > 0.0:
        # bend the trunk to a steady forward lean (the source's own lean swings through the stride)
        v = P["neck_01"].head - P["pelvis"].head
        lean = math.degrees(math.atan2(-v.y, v.z))
        delta = math.radians((SLIDE_LEAN - lean) * low)
        for n, f in AN.SPINE_SHARE:
            PO.rotate_world(rig, n, Quaternion(Vector((1.0, 0.0, 0.0)), delta * f))
    for s in "lr":
        K.replant(rig, b, s)
    P["clavicle_l"].rotation_quaternion = CLAV_L       # the bat arm's shoulder stays put (no running shrug)
    AN.upd()
    S = P["upperarm_l"].head.copy()
    Hc = S + Vector((0.05, -0.08 - 0.10 * swing, -0.45))
    uc = Vector((0.03, -math.cos(math.radians(carry)), -math.sin(math.radians(carry)))).normalized()
    if w > 0.0:
        Hr, ur = reach(S, toe)
        H, u = Hc.lerp(Hr, w), uc.lerp(ur, w).normalized()
    else:
        H, u = Hc, uc
    err = hold_bat(H, u, Vector((0.25, 1.0, -0.1)))
    head = P["head"].head
    far = Vector((head.x, head.y - 20.0, 1.2))
    near = Vector((S.x + 0.1, S.y - 2.2, b.ground))
    PO.aim_head(rig, far.lerp(near, low) - head, neck_share=0.45)
    return err


def bat_toe():
    return (rig.matrix_world.inverted() @ sock.matrix_world).translation.copy()


for name, src, carry, damp in (("backup", "Walk_Loop", 48.0, 1.0), ("run", "Jog_Fwd_Loop", 35.0, 0.4)):
    zm, z0, z1 = K.pelvis_bob(RT, src)
    BOB[src] = (zm, damp)
    print(f"BOB {src}: pelvis {z0:.3f}..{z1:.3f} m, kept x{damp}")
    sw = arm_swing(src)
    RT.use(src)
    f0, f1 = (float(x) for x in RT.frames)
    per = (f1 - f0) / RT.fps
    n = max(2, int(round(per * FPS)))
    poses, worst = [], 0.0
    for i in range(n + 1):
        ph = (i / n) % 1.0
        worst = max(worst, runner_pose(src, ph, sw(ph), carry=carry))
        poses.append(AN.capture(rig))
    poses[-1] = poses[0]
    AN.bake(rig, name, poses)
    v = src_speed(src)
    RUN_META[name] = {"loop": True, "duration": round(n / FPS, 4), "speed": round(v, 3), "source": src}
    print(f"CLIP {name}: {src}, {n} frames, in-place speed {v:.2f} m/s, bat-arm miss {worst:.3f}")

# the slide starts at the run cycle's phase 0: switch to it when the 'run' loop wraps
V_RUN = RUN_META["run"]["speed"]
PER = RUN_META["run"]["duration"]
S_DOWN, S_GND, S_UP, S_END = 0.06, 0.40, 0.78, 1.10
sw = arm_swing("Jog_Fwd_Loop")
RT.use("Jog_Fwd_Loop")
poses, toe, worst, T0 = [], [], 0.0, None
for i in range(int(round(S_END * FPS)) + 1):
    t = i / FPS
    ph = (t / PER) % 1.0
    low = K.ease(t, 0.0, 0.34) * (1.0 - K.ease(t, 0.80, 1.08))
    w = K.ease(t, S_DOWN, S_GND) * (1.0 - K.ease(t, S_UP, 1.02))
    T = None
    if t >= S_GND - 1e-6:
        # once down, the toe slides at the run speed in a straight line (the arm takes up the stride's bob)
        T = T0 - Vector((0.0, V_RUN * (t - S_GND), 0.0)) if T0 else None
    worst = max(worst, runner_pose("Jog_Fwd_Loop", ph, sw(ph), t, low=low, w=w, fwd=V_RUN * t, toe=T))
    if T0 is None and t >= S_GND - 1e-6:
        T0 = bat_toe()
        T0.z = b.ground
    poses.append(AN.capture(rig))
    p = bat_toe()
    toe.append([round(t, 4), round(p.x, 4), round(p.y, 4), round(p.z, 4)])
AN.bake(rig, "slide", poses)
grounded = [r for r in toe if r[3] < b.ground + 0.005]
RUN_META["slide"] = {"duration": S_END, "speed": V_RUN, "start_phase": 0.0,
                     "grounded": [grounded[0][0], grounded[-1][0]] if grounded else None,
                     "toe": toe, "frame": "root still; the runner moves -Y inside the clip"}
print(f"CLIP slide: {len(poses)} frames, toe on the turf {grounded[0][0] if grounded else None}.."
      f"{grounded[-1][0] if grounded else None} s, bat-arm miss {worst:.3f}")
RT.cleanup()
rig.animation_data.action = act
for m in meshes:
    m.hide_viewport = False

# where the ball meets the front pad: the front of the left shin at impact
sc.frame_set(1 + int(round(T_IMP * FPS)))
calf = P["calf_l"]
shin = calf.head.lerp(calf.tail, 0.42)
toward_bowler = Vector((1.0, -0.1, 0.0)).normalized()
pad_pt = shin + toward_bowler * 0.12
bat_toe = (rig.matrix_world.inverted() @ sock.matrix_world).translation
print("PAD point at impact", tuple(round(c, 3) for c in pad_pt), "| bat toe", tuple(round(c, 3) for c in bat_toe),
      "| front ankle", tuple(round(c, 3) for c in P["foot_l"].head))
meta = {
    "fps": FPS,
    "clips": {"defence": {"duration": (N - 1) / FPS, "impact": T_IMP, "pad_point": [round(c, 4) for c in pad_pt],
                          "front_lands": T_LAND},
              "drive": {"duration": D_END, "contact": D_IMP, "front_lands": D_LAND}},
    "frame": "armature space: faces -Y, bowler at +X",
}
meta["clips"].update(RUN_META)
rig.animation_data.action = act
if EXPORT:
    out = os.path.join(C.PUBLIC, "players", "batter.glb")
    EX.export_glb(rig, meshes + [sock], out, animations=True)
    with open(os.path.join(C.PUBLIC, "players", "batter.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "batter_anim.blend"))

if SHEET:
    out_dir = os.path.join("D:/Tools/tmp/anim", "bat")
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
    # the bat prop on its socket, so the sheet shows it
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(C.PUBLIC, "props", "bat.glb"))
    for o in set(bpy.data.objects) - before:
        if o.parent is None:
            o.parent = sock
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.location = (0, 0, 0)
            o.rotation_mode = "QUATERNION"
            o.rotation_quaternion = (1, 0, 0, 0)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    turf = bpy.context.object
    turf.scale = (30, 14, 1)
    mt = bpy.data.materials.new("turf")
    turf.data.materials.append(mt)
    mw = bpy.data.materials.new("paint")
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.05, 0.3, 0.0))   # popping crease ~ in front of the stance
    o = bpy.context.object
    o.scale = (0.05, 3.66, 0.004)
    o.data.materials.append(mw)
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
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
    sun.rotation_euler = (math.radians(50), 0, math.radians(60))
    sc.collection.objects.link(sun)
    for mat, col in ((mt, (0.12, 0.3, 0.08, 1)), (mw, (0.9, 0.9, 0.9, 1))):
        mat.use_nodes = True
        mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = col
    cams = {   # bowler's end (umpire), square leg (behind the batter's back), point (in front of him)
        "umpire": ((20.0, 0.3, 2.0), (0.2, 0.0, 0.8), 6),
        "leg": ((0.3, 6.0, 1.1), (0.25, 0.0, 0.75), 30),
        "point": ((0.6, -5.0, 1.1), (0.25, 0.0, 0.75), 30),
    }
    times = [0.0, 0.30, 0.46, 0.55, 0.62, 0.70, 0.76, 0.80, 0.90, 1.25, 1.50, 1.80]
    for name, (loc, tgt, fov) in cams.items():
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
            sc.frame_set(1 + int(round(t * FPS)))
            sc.render.filepath = os.path.join(out_dir, f"{name}_{k:02d}.png")
            bpy.ops.render.render(write_still=True)
    with open(os.path.join(out_dir, "times.json"), "w") as f:
        json.dump(times, f)
    print("SHEET frames in", out_dir)
