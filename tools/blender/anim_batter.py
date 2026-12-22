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

# ------------------------------------------------------------------------------------------------ leave (no shot)
# Padding up: the defence's big front-foot stride and the pad thrust at the ball, but the bat lifted high out of the
# way (shouldering arms) and held there until the ball is past. Law 36.1.4: with no shot offered, a ball striking
# outside the line of off stump can still be out.
th_l = AN.Curve([(0.0, 14.8), (T_BL, 14.8), (0.30, 40.0), (0.45, 105.0), (0.58, 150.0), (0.68, 166.0), (1.30, 166.0),
                 (T_END, 128.0)])
ph_l = AN.Curve([(0.0, -16.0), (T_BL, -16.0), (0.45, -40.0), (0.68, -72.0), (1.30, -72.0), (T_END, -45.0)])


def leave_vecs(t):
    th, ph = math.radians(th_l(t)), math.radians(ph_l(t))
    hd = math.sin(th) * FW + math.cos(th) * UPV
    face = math.cos(th) * FW - math.sin(th) * UPV
    q = Quaternion().slerp(R_FIX, 1.0 - smooth(t, T_BL, 0.45))
    return q @ hd, q @ (face * math.cos(ph) + hd.cross(face) * math.sin(ph))


LEAVE = dict(DEF)
LEAVE.update({
    "grip": AN.Curve([(0.0, GC0), (T_BL, GC0), (0.30, GC0 + Vector((-0.05, 0.03, 0.08))), (0.45, (-0.04, -0.20, 1.10)),
                      (0.60, (0.02, -0.16, 1.36)), (0.70, (0.06, -0.12, 1.46)), (1.30, (0.08, -0.12, 1.46)),
                      (T_END, (0.10, -0.18, 1.32))]),
    "bat_hd": lambda t: leave_vecs(t)[0],
    "bat_face": lambda t: leave_vecs(t)[1],
    "spine": AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.40, (-4, -2, -3)), (0.60, (2, 1, 12)), (T_IMP, (4, 2, 28)),
                       (1.25, (4, 2, 27)), (T_END, (3, 2, 22))]),
    "poles": {"l": Vector((0.6, -0.8, -0.2)), "r": Vector((-0.6, -0.4, -0.7))},
})


def bake_clip(name, cv, end, at=None):
    poses, worst = [], {}
    for i in range(int(round(end * FPS)) + 1):
        t = i / FPS
        e = batter_pose(t, cv)
        for k, v in e.items():
            if v > worst.get(k, (0, 0))[0]:
                worst[k] = (v, t)
        poses.append(AN.capture(rig))
    print(f"{name.upper()} IK reach misses (m, at t):", {k: (round(v, 3), round(t, 2)) for k, (v, t) in worst.items() if v > 0.004})
    return AN.bake(rig, name, poses)


act_leave = bake_clip("leave", LEAVE, T_END)

# ------------------------------------------------------------------------------------------------ lunge (a stumping chance)
# Stretching forward to a spinner's ball outside off and beaten: the defence's push with a longer stride and the weight
# thrown further forward, so the back foot's heel comes up, the toe drags a few centimetres and then lifts clear of the
# turf as he overbalances, and comes back down (further forward) as he regains his balance. When the bails come off
# decides it: foot in the air, or down on the line, out; down behind the line, not out.
FFA_L = FA0 + Vector((0.60, -0.14, 0.0))
SH_L = FFA_L - FFA                                       # the stride's extra reach, for the bat and the eyes
front_l = [
    (0.0, FA0, FYAW0, 0, 0), (T_LIFT, FA0, FYAW0, 0, 0),
    (0.48, FA0 + Vector((0.12, -0.03, 0.09)), 24, 12, 0),
    (0.60, FA0 + Vector((0.40, -0.10, 0.10)), 34, 0, 0),
    (T_LAND, FFA_L + Vector((0.0, 0.0, 0.035)), 38, -14, 0),
    (T_LAND + 0.06, FFA_L, F_YAW, 0, 0), (T_END, FFA_L, F_YAW, 0, 0),
]


def ball_at(dx, pitch, lift=0.0):
    return AN.ankle_for_ball(rig, "r", BALL_B + Vector((dx, 0.0, 0.0)), BYAW0, pitch) + Vector((0.0, 0.0, lift))


L_DOWN = T_IMP + 0.50                                    # the back foot is down again
back_l = [
    (0.0, BA0, BYAW0, 0, 0), (0.62, BA0, BYAW0, 0, 0),
    (T_IMP - 0.04, ball_at(0.0, 26), BYAW0, 26, -26),             # heel up, the ball of the foot on the turf
    (T_IMP + 0.06, ball_at(0.03, 40, 0.004), BYAW0, 40, -36),     # the toe drags forward
    (T_IMP + 0.14, ball_at(0.07, 44, 0.06), BYAW0 + 4, 44, -20),  # and lifts clear
    (T_IMP + 0.28, ball_at(0.09, 42, 0.08), BYAW0 + 4, 42, -18),  # overbalancing
    (L_DOWN - 0.08, ball_at(0.07, 36, 0.028), BYAW0 + 2, 36, -28),
    (L_DOWN, ball_at(0.05, 32), BYAW0 + 2, 32, -32),              # down again, 5 cm further forward
    (T_END, ball_at(0.05, 22), BYAW0 + 2, 22, -22),
]
LUNGE = dict(DEF)
LUNGE.update({
    "FRONT": [AN.Curve([(k[0], k[i]) for k in front_l]) for i in range(1, 5)],
    "BACK": [AN.Curve([(k[0], k[i]) for k in back_l]) for i in range(1, 5)],
    "pelvis_d": AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.36, (-0.03, 0.01, 0.0)), (0.55, (0.10, -0.02, -0.03)),
                          (T_LAND, (0.31, -0.07, -0.11)), (T_IMP, (0.39, -0.08, -0.16)), (T_IMP + 0.14, (0.43, -0.09, -0.18)),
                          (T_IMP + 0.32, (0.43, -0.09, -0.18)), (L_DOWN + 0.1, (0.37, -0.08, -0.14)),
                          (T_END, (0.33, -0.07, -0.11))]),
    "pelvis_yaw": AN.Curve([(0.0, 0.0), (T_BL, 0.0), (0.40, -3.0), (T_LAND, 5.0), (T_IMP, 8.0), (T_END, 5.0)]),
    "spine": AN.Curve([(0.0, (0, 0, 0)), (T_BL, (0, 0, 0)), (0.40, (-4, -2, -3)), (0.60, (2, 3, 16)), (T_IMP, (4, 7, 40)),
                       (T_IMP + 0.18, (4, 8, 44)), (T_IMP + 0.32, (4, 8, 45)), (L_DOWN + 0.1, (4, 7, 37)), (T_END, (3, 5, 30))]),
    "grip": AN.Curve([(0.0, GC0), (T_BL, GC0), (0.46, GC0 + Vector((-0.12, 0.06, 0.20))),
                      (0.62, GC0.lerp(GC_I + SH_L, 0.55) + Vector((0.0, 0.0, 0.10))), (T_IMP, GC_I + SH_L),
                      (1.25, GC_I + SH_L + Vector((0.0, 0.0, 0.01))), (T_END, GC_I + SH_L + Vector((-0.06, 0.02, 0.07)))]),
    "look": AN.Curve([(0.0, (17.5, -0.6, 2.0)), (0.50, (17.0, -0.6, 1.9)), (0.62, (7.0, -0.35, 0.2)),
                      (T_IMP - 0.04, FFA_L + Vector((0.6, -0.15, 0.1))), (T_IMP + 0.1, FFA_L + Vector((0.2, -0.25, 0.1))),
                      (1.30, FFA_L + Vector((-0.4, -0.3, 0.1))), (T_END, (17.0, -0.4, 1.7))]),
})
act_lunge = bake_clip("lunge", LUNGE, T_END)

# ------------------------------------------------------------------------------------------------ back-foot defence
# Back and across: the back foot goes back towards the stumps and across to off, the front foot follows a little, the
# body stays tall and the bat comes down straight just outside the line of the back pad, which takes the ball
# (lbw on the back foot; the shooter that keeps low).
B_MOVE, B_LAND, B_IMP, B_END = 0.36, 0.62, 0.80, 1.70
BBA = BA0 + Vector((-0.20, -0.13, 0.0))
b_back = [
    (0.0, BA0, BYAW0, 0, 0), (B_MOVE, BA0, BYAW0, 0, 0),
    (0.48, BA0 + Vector((-0.10, -0.07, 0.07)), BYAW0 + 12, 8, 0),
    (B_LAND, BBA + Vector((0.0, 0.0, 0.02)), BYAW0 + 22, -6, 0),
    (B_LAND + 0.06, BBA, BYAW0 + 24, 0, 0), (B_END, BBA, BYAW0 + 24, 0, 0),
]
BFA = FA0 + Vector((-0.10, -0.08, 0.0))
b_front = [
    (0.0, FA0, FYAW0, 0, 0), (0.50, FA0, FYAW0, 0, 0),
    (0.64, FA0 + Vector((-0.06, -0.05, 0.05)), FYAW0 + 6, 6, 0),
    (0.74, BFA, FYAW0 + 8, 0, 0), (B_END, BFA, FYAW0 + 8, 0, 0),
]
TOE_B = BBA + Vector((0.17, -0.21, -ANK + 0.10))
HD_B = Vector((0.16, -0.02, 0.99)).normalized()
GRIP_B = TOE_B + HD_B * D_GC
BACKDEF = {
    "pelvis_d": AN.Curve([(0.0, (0, 0, 0)), (B_MOVE, (0, 0, 0)), (0.50, (-0.06, -0.04, 0.01)),
                          (B_LAND, (-0.12, -0.08, 0.02)), (B_IMP, (-0.12, -0.09, 0.03)), (B_END, (-0.11, -0.08, 0.02))]),
    "pelvis_yaw": AN.Curve([(0.0, 0.0), (B_MOVE, 0.0), (B_LAND, 10.0), (B_IMP, 14.0), (B_END, 12.0)]),
    "spine": AN.Curve([(0.0, (0, 0, 0)), (B_MOVE, (0, 0, 0)), (0.55, (2, 1, 4)), (B_IMP, (6, 4, 12)),
                       (1.25, (6, 4, 11)), (B_END, (4, 3, 8))]),
    "FRONT": [AN.Curve([(k[0], k[i]) for k in b_front]) for i in range(1, 5)],
    "BACK": [AN.Curve([(k[0], k[i]) for k in b_back]) for i in range(1, 5)],
    "bat_hd": AN.Curve([(0.0, HD0), (T_BL, HD0), (0.46, (0.80, -0.12, -0.58)), (0.64, (0.40, -0.10, 0.91)),
                        (B_IMP, HD_B), (1.25, HD_B), (B_END, (0.12, -0.04, 0.99))]),
    "bat_face": AN.Curve([(0.0, FACE0), (T_BL, FACE0), (0.46, (0.15, -0.95, 0.10)), (0.64, (0.75, -0.62, -0.15)),
                          (B_IMP, (0.97, -0.14, -0.18)), (1.25, (0.97, -0.14, -0.18)), (B_END, (0.97, -0.20, -0.05))]),
    "grip": AN.Curve([(0.0, GC0), (T_BL, GC0), (0.46, GC0 + Vector((-0.14, 0.05, 0.22))),
                      (0.64, GC0.lerp(GRIP_B, 0.6) + Vector((0.0, 0.0, 0.10))), (B_IMP, GRIP_B),
                      (1.25, GRIP_B + Vector((0.0, 0.0, 0.01))), (B_END, GRIP_B + Vector((-0.04, 0.02, 0.06)))]),
    "look": AN.Curve([(0.0, (17.5, -0.6, 2.0)), (0.50, (17.0, -0.6, 1.9)), (0.62, (7.0, -0.35, 0.3)),
                      (B_IMP - 0.04, BBA + Vector((0.7, -0.15, 0.25))), (B_IMP + 0.1, BBA + Vector((0.4, -0.2, 0.15))),
                      (1.30, BBA + Vector((0.5, -0.2, 0.1))), (B_END, (17.0, -0.4, 1.7))]),
    "poles": POLES,
    "clamp": True,
}
act_back = bake_clip("back", BACKDEF, B_END)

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
TC_SLIDE = 0.45      # the grounded toe is put on the line at this clip time (runout.ts)
# then he runs on through and pulls up (the clip's last frame holds while the replay and any reaction play): slowing
# from S_SLOW to a stop at S_STOP, the cycle's phase slowing with the speed so the planted foot stays put, the last
# strides blending into a stand from S_STAND
S_SLOW, S_STAND, S_STOP, S_HOLD = 1.00, 1.30, 1.75, 2.00
sw = arm_swing("Jog_Fwd_Loop")
RT.use("Jog_Fwd_Loop")
RUN_POSES = {}


def travel(t, prof):
    """Metres covered by time t: the run speed from 0, then the speed profile [(t, v), ...] (linear between its
    keys, the first key's speed the run's), held at the last speed after it."""
    d, tp, vp = 0.0, 0.0, V_RUN
    for tk, vk in prof:
        if t <= tk:
            vt = vp + (vk - vp) * (t - tp) / max(1e-9, tk - tp)
            return d + 0.5 * (vp + vt) * (t - tp)
        d += 0.5 * (vp + vk) * (tk - tp)
        tp, vp = tk, vk
    return d + vp * (t - tp)


def run_phase(dist):
    """The cycle's phase once he has covered `dist` (a loop carries him V_RUN * PER)."""
    return (dist / (V_RUN * PER)) % 1.0


runner_pose("Jog_Fwd_Loop", 0.0, sw(0.0))
PR0 = P["pelvis"].head.copy()          # the run's pelvis at phase 0, in place
GZ = b.ground
CARRY_U = Vector((0.03, -math.cos(math.radians(35)), -math.sin(math.radians(35)))).normalized()


def stand_cap(x, y, look):
    """Standing still after the run: the bat carried in the left hand, the right hand by his side."""
    off = Vector((x - b.pel.x, y - b.pel.y, 0.0))
    c = {"pelvis": Vector((x, y, b.pel.z - 0.03)), "pelvis_rot": (0.0, 5.0, 0.0), "spine_rot": (0.0, 3.0, 0.0),
         "foot_l": Vector((x + 0.15, y + 0.02, b.ANK)), "foot_r": Vector((x - 0.15, y + 0.08, b.ANK)),
         "foot_l_yaw": 8.0, "foot_r_yaw": -10.0, "knee_l": Vector((0.2, -1.0, 0.1)), "knee_r": Vector((-0.2, -1.0, 0.1)),
         "hand_r": b.side_hand("r", fwd=0.02) + off, "elbow_r": Vector((-0.3, 0.8, -0.3)), "fingers_r": 0.45,
         "look": look}
    K.solve(rig, c)
    P["clavicle_l"].rotation_quaternion = CLAV_L
    AN.upd()
    S = P["upperarm_l"].head.copy()
    hold_bat(S + Vector((0.05, -0.10, -0.46)), Vector((0.03, -math.cos(math.radians(40)), -math.sin(math.radians(40)))).normalized(),
             Vector((0.25, 1.0, -0.1)))
    return AN.capture(rig)


def finish_meta(name, dur, toe, cross=None, extra=None):
    """Run-out clip meta: the toe's track, its grounded span, and when (and how fast) the grounded toe is put on the
    line: `cross`, or 0.08 s after it first touches."""
    grounded = [r for r in toe if r[3] < b.ground + 0.005]
    g0 = grounded[0][0] if grounded else None
    if cross is None:
        cross = round(g0 + 0.08, 4)
    i = min(len(toe) - 2, max(1, int(round(cross * FPS))))
    v = (toe[i - 1][2] - toe[i + 1][2]) * FPS / 2.0
    ok = all(r[3] < b.ground + 0.005 for r in toe if cross - 0.05 <= r[0] <= cross + 0.12)
    RUN_META[name] = {"duration": dur, "speed": V_RUN, "start_phase": 0.0,
                      "grounded": [g0, grounded[-1][0]] if grounded else None, "toe": toe,
                      "cross": cross, "cross_speed": round(v, 3), "frame": "root still; the runner moves -Y inside the clip",
                      **(extra or {})}
    print(f"CLIP {name}: {len(toe)} frames, toe on the turf {g0}..{grounded[-1][0] if grounded else None} s, "
          f"crosses at {cross} s at {v:.2f} m/s, grounded through the crossing: {ok}")


S_PROF = [(S_SLOW, V_RUN), (S_STOP, 0.0)]
poses, toe, worst, T0, STAND = [], [], 0.0, None, None
for i in range(int(round(S_HOLD * FPS)) + 1):
    t = i / FPS
    dist = travel(t, S_PROF)
    ph = run_phase(dist)
    low = K.ease(t, 0.0, 0.34) * (1.0 - K.ease(t, 0.80, 1.08))
    w = K.ease(t, S_DOWN, S_GND) * (1.0 - K.ease(t, S_UP, 1.02))
    T = None
    if t >= S_GND - 1e-6:
        # once down, the toe slides at the run speed in a straight line (the arm takes up the stride's bob)
        T = T0 - Vector((0.0, V_RUN * (t - S_GND), 0.0)) if T0 else None
    worst = max(worst, runner_pose("Jog_Fwd_Loop", ph, sw(ph), t, low=low, w=w, fwd=dist, toe=T))
    if T0 is None and t >= S_GND - 1e-6:
        T0 = bat_toe()
        T0.z = b.ground
    pose = AN.capture(rig)
    k = K.ease(t, S_STAND, S_STOP)
    if k > 0.0:
        if STAND is None:
            y_end = PR0.y - travel(S_STOP, S_PROF)
            STAND = stand_cap(PR0.x, y_end, Vector((PR0.x - 3.0, y_end - 6.0, 1.3)))
        pose = AN.blend(pose, STAND, k)
        AN.apply_pose(rig, pose)
    poses.append(pose)
    p = bat_toe()
    toe.append([round(t, 4), round(p.x, 4), round(p.y, 4), round(p.z, 4)])
AN.bake(rig, "slide", poses)
RUN_POSES["slide"] = poses
finish_meta("slide", S_HOLD, toe, cross=TC_SLIDE)
print(f"  slide: bat-arm miss {worst:.3f}, standing from {S_STOP} s")


# ---- run-out styles (the user's list, 22 December 2026: "different scenarios and different styles diving batsmen,
# falling, etc."). 'dive': the last stride, a push off one foot, flying flat with the bat out in front, landing on his
# chest with the bat's toe on the turf ahead and sliding on; then he props up on his elbow and looks round at the
# umpire. 'fall': his feet tangle; he staggers a stride, goes down on his knees and onto his front with the bat shoved
# out along the turf, and lies there. Both start from the run loop at phase 0 like the slide (the body moving -Y
# inside the clip), the run handing over to the solved move during the last stride.
def run_frame(t, dist):
    """The run cycle having covered `dist`, the bat carried: the pose and each foot's (ankle, yaw, pitch, toe)."""
    ph = run_phase(dist)
    runner_pose("Jog_Fwd_Loop", ph, sw(ph), t, fwd=dist)
    return AN.capture(rig), {s: AN.foot_state(rig, s) for s in "lr"}


def bake_move(name, dur, prof, b0, b1, ctrl, bat):
    """The run until b0, blended into the solved move by b1. ctrl(t, dist, run_feet) gives K.solve controls (with
    'hand_r_at': the right wrist's target from the right shoulder); bat(t, S) the left wrist and the bat's direction
    from the left shoulder. run_feet: the run's feet now, held from b1."""
    poses, toe, worst = [], [], {}
    feet = None
    for i in range(int(round(dur * FPS)) + 1):
        t = i / FPS
        dist = travel(t, prof)
        k = K.ease(t, b0, b1)
        run = None
        if t <= b1 + 1e-6 or k < 1.0:
            run, feet = run_frame(t, dist)
        if k > 0.0:
            c = ctrl(t, dist, feet)
            at_r = c.pop("hand_r_at", None)
            if at_r is not None:
                K.solve(rig, c)
                c["hand_r"] = at_r(P["upperarm_r"].head.copy())
            err = K.solve(rig, c)
            P["clavicle_l"].rotation_quaternion = CLAV_L
            AN.upd()
            H, u = bat(t, P["upperarm_l"].head.copy())
            err["bat"] = hold_bat(H, u, Vector((0.3, 0.2, -1.0)))
            for kk, v in err.items():
                if v > worst.get(kk, (0.0, 0.0))[0]:
                    worst[kk] = (v, t)
            pose = AN.capture(rig)
            if k < 1.0:
                pose = AN.blend(run, pose, k)
                AN.apply_pose(rig, pose)
        else:
            pose = run
        poses.append(pose)
        p = bat_toe()
        toe.append([round(t, 4), round(p.x, 4), round(p.y, 4), round(p.z, 4)])
    AN.bake(rig, name, poses)
    RUN_POSES[name] = poses
    bad = {kk: (round(v, 3), round(tt, 2)) for kk, (v, tt) in worst.items() if v > 0.004}
    print(f"  {name}: IK misses > 4 mm: {bad or 'none'}")
    return toe


def pel_at(dist, z):
    return Vector((PR0.x, PR0.y - dist, z))


def lerp_foot(rf, s, tgt, k, pitch, yaw=0.0, toe=0.0):
    """The run's foot (held) moved towards tgt by k, its angles towards the given ones."""
    ank, y0, p0, t0 = rf[s]
    return ank.lerp(tgt, k), y0 + (yaw - y0) * k, p0 + (pitch - p0) * k, t0 + (toe - t0) * k


def wrist_on_turf(S, fwd, side=0.0, h=0.12):
    """The left wrist low over the turf ahead of the shoulder, and the bat's direction that puts its toe on it."""
    H = Vector((S.x + side, S.y - fwd, GZ + h))
    return H, toe_at(H, 0.0, dx=0.03)


# -- the dive
D_B0, D_PUSH, D_AIR, D_LAND, D_SLIDE, D_PROP, D_LOOK, D_END = 0.12, 0.30, 0.42, 0.56, 0.90, 1.15, 1.40, 1.90
D_PROF = [(D_PUSH, V_RUN), (D_LAND, 5.6), (D_SLIDE, 0.0)]
d_z = AN.Curve([(0.0, PR0.z), (D_B0, PR0.z - 0.02), (D_PUSH, PR0.z - 0.14), (D_AIR, GZ + 0.58), (D_LAND, GZ + 0.21),
                (D_SLIDE, GZ + 0.17), (D_PROP, GZ + 0.18), (D_END, GZ + 0.18)])
d_rot = AN.Curve([(0.0, (0.0, 12.0, 0.0)), (D_B0, (0.0, 14.0, 0.0)), (D_PUSH, (0.0, 45.0, 0.0)), (D_AIR, (0.0, 78.0, 0.0)),
                  (D_LAND, (0.0, 88.0, 0.0)), (D_SLIDE, (0.0, 90.0, 0.0)), (D_END, (0.0, 90.0, 0.0))])
d_spine = AN.Curve([(0.0, (0.0, 6.0, 0.0)), (D_PUSH, (0.0, 4.0, 0.0)), (D_AIR, (0.0, -12.0, 0.0)), (D_LAND, (0.0, -8.0, 0.0)),
                    (D_SLIDE, (0.0, -6.0, 0.0)), (D_PROP, (-10.0, -26.0, 0.0)), (D_LOOK, (-16.0, -30.0, 0.0)),
                    (D_END, (-16.0, -30.0, 0.0))])
d_look = AN.Curve([(0.0, (0.0, -8.0, 0.4)), (D_PUSH, (0.0, -5.0, -0.3)), (D_LAND, (0.0, -4.0, -0.4)),
                   (D_SLIDE, (0.0, -4.0, -0.2)), (D_PROP, (-2.0, -4.0, 0.6)), (D_LOOK, (-5.0, -3.0, 1.4)),
                   (D_END, (-5.0, -3.0, 1.4))])
d_fpitch = AN.Curve([(D_PUSH, 40.0), (D_AIR, 150.0), (D_LAND, 125.0), (D_SLIDE, 100.0), (D_END, 100.0)])
d_hand_r = AN.Curve([(0.0, (-0.08, -0.05, -0.50)), (D_B0, (-0.08, -0.05, -0.50)), (D_PUSH, (-0.06, -0.40, -0.25)),
                     (D_AIR, (-0.06, -0.52, -0.12)), (D_LAND, (-0.12, -0.42, -0.24)), (D_SLIDE, (-0.14, -0.38, -0.25)),
                     (D_PROP, (-0.04, -0.22, -0.40)), (D_END, (-0.04, -0.22, -0.40))])
D_GROUND_R = AN.Curve([(0.0, 0.0), (D_LAND - 0.05, 0.0), (D_LAND, 1.0), (D_END, 1.0)])


def dive_ctrl(t, dist, rf):
    pel = pel_at(dist, d_z(t))
    rot = d_rot(t)
    qp = AN.ypr(*rot)
    c = {"pelvis": pel, "pelvis_rot": tuple(rot), "spine_rot": tuple(d_spine(t)), "look": pel + Vector(d_look(t))}
    k = K.ease(t, D_PUSH, D_AIR)
    for s in "lr":
        g = b.sgn[s]
        trail = pel + Vector((g * 0.12, 0.80, 0.02)).lerp(Vector((g * 0.13, 0.84, GZ + 0.15 - pel.z)), K.ease(t, D_AIR, D_LAND))
        ank, yaw, pitch, toe = lerp_foot(rf, s, trail, k, d_fpitch(t))
        c[f"foot_{s}"], c[f"foot_{s}_yaw"], c[f"foot_{s}_pitch"], c[f"toe_{s}"] = ank, yaw, pitch, toe
        c[f"knee_{s}"] = qp @ Vector((0.0, -1.0, 0.05))
    off, gk = Vector(d_hand_r(t)), D_GROUND_R(t)

    def at_r(S):
        H = S + off
        H.z = H.z + (GZ + 0.05 - H.z) * gk
        return H
    c["hand_r_at"] = at_r
    c["elbow_r"] = Vector((-0.8, 0.0, -0.6))
    kf = K.ease(t, D_B0, D_AIR)
    c["hand_r_F"] = tuple(Vector((0.0, -0.3, -1.0)).lerp(Vector((0.0, -1.0, -0.15)), kf))
    c["hand_r_D"] = tuple(Vector((-1.0, 0.0, 0.0)).lerp(Vector((0.0, 0.0, 1.0)), kf))
    c["fingers_r"], c["thumb_r"] = 0.25, (0.15, 0.2, 0.15)
    return c


def dive_bat(t, S):
    k = K.ease(t, D_B0 + 0.04, D_AIR)
    H = (S + Vector((0.05, -0.08, -0.45))).lerp(S + Vector((0.04, -0.52, -0.10)), k)
    u = CARRY_U.lerp(Vector((0.03, -0.94, -0.33)).normalized(), k).normalized()
    kg = K.ease(t, D_LAND - 0.07, D_LAND)
    if kg > 0.0:
        Hg, ug = wrist_on_turf(S, 0.50 - 0.06 * K.ease(t, D_SLIDE, D_PROP), 0.04)
        H, u = H.lerp(Hg, kg), u.lerp(ug, kg).normalized()
    return H, u


toe = bake_move("dive", D_END, D_PROF, D_B0, D_PUSH, dive_ctrl, dive_bat)
finish_meta("dive", D_END, toe, extra={"lands": D_LAND})


# -- the fall
F_B0, F_TRIP, F_STAG, F_KNEE, F_DOWN, F_REST, F_END = 0.12, 0.30, 0.46, 0.60, 0.74, 1.02, 1.90
F_PROF = [(F_TRIP, V_RUN), (F_STAG, 5.4), (F_KNEE, 4.4), (F_DOWN, 3.2), (F_REST, 0.0)]
f_z = AN.Curve([(0.0, PR0.z), (F_B0, PR0.z), (F_TRIP, PR0.z - 0.04), (F_STAG, PR0.z - 0.24), (F_KNEE, GZ + 0.50),
                (F_DOWN, GZ + 0.22), (F_REST, GZ + 0.17), (F_END, GZ + 0.17)])
f_rot = AN.Curve([(0.0, (0.0, 12.0, 0.0)), (F_TRIP, (0.0, 20.0, 0.0)), (F_STAG, (-4.0, 40.0, 0.0)), (F_KNEE, (-6.0, 50.0, 0.0)),
                  (F_DOWN, (-8.0, 84.0, 0.0)), (F_REST, (-10.0, 90.0, 0.0)), (F_END, (-10.0, 90.0, 0.0))])
f_spine = AN.Curve([(0.0, (0.0, 6.0, 0.0)), (F_TRIP, (0.0, 4.0, 0.0)), (F_STAG, (6.0, 16.0, 0.0)), (F_KNEE, (10.0, 12.0, 0.0)),
                    (F_DOWN, (12.0, -2.0, 0.0)), (F_REST, (14.0, -8.0, 0.0)), (F_END, (16.0, -12.0, 0.0))])
f_look = AN.Curve([(0.0, (0.0, -8.0, 0.4)), (F_TRIP, (0.0, -3.0, -0.6)), (F_KNEE, (0.0, -2.0, -0.5)),
                   (F_DOWN, (1.0, -3.0, -0.2)), (F_REST, (2.0, -3.0, 0.2)), (F_END, (3.0, -2.0, 0.8))])
f_hand_r = AN.Curve([(0.0, (-0.08, -0.05, -0.50)), (F_B0, (-0.08, -0.05, -0.50)), (F_TRIP, (-0.22, -0.22, -0.18)),
                     (F_STAG, (-0.26, -0.42, -0.12)), (F_KNEE, (-0.16, -0.44, -0.40)), (F_DOWN, (-0.20, -0.36, -0.30)),
                     (F_REST, (-0.30, -0.18, -0.28)), (F_END, (-0.30, -0.18, -0.28))])
F_GROUND_R = AN.Curve([(0.0, 0.0), (F_KNEE, 0.0), (F_DOWN - 0.02, 1.0), (F_END, 1.0)])
# which foot is planted as he trips (the run at F_TRIP): it takes the stagger step; the other one catches
_run, _feet = run_frame(F_TRIP, travel(F_TRIP, F_PROF))
F_STEP = "l" if _feet["l"][0].z <= _feet["r"][0].z else "r"
_p_stag = pel_at(travel(F_STAG, F_PROF), f_z(F_STAG))
STAG_LAND = Vector((_p_stag.x + b.sgn[F_STEP] * 0.13, _p_stag.y - 0.30, b.ANK))
print(f"  fall: the {F_STEP} foot staggers")


def fall_ctrl(t, dist, rf):
    pel = pel_at(dist, f_z(t))
    rot = f_rot(t)
    qp = AN.ypr(*rot)
    c = {"pelvis": pel, "pelvis_rot": tuple(rot), "spine_rot": tuple(f_spine(t)), "look": pel + Vector(f_look(t))}
    for s in "lr":
        g = b.sgn[s]
        ank0, yaw0, pitch0, toe0 = rf[s]
        if s == F_STEP:      # the stagger step out in front
            k1 = K.ease(t, F_TRIP, F_STAG)
            u = min(1.0, max(0.0, (t - F_TRIP) / (F_STAG - F_TRIP)))
            p = ank0.lerp(STAG_LAND, k1) + Vector((0.0, 0.0, 0.16 * math.sin(math.pi * u)))
            pitch = pitch0 + (0.0 - pitch0) * k1
        else:                # the foot that catches: dragged along behind on its toe
            k1 = K.ease(t, F_TRIP, F_TRIP + 0.10)
            p = ank0.lerp(pel + Vector((g * 0.12, 0.62, GZ + 0.11 - pel.z)), k1)
            pitch = pitch0 + (70.0 - pitch0) * k1
        k2 = K.ease(t, F_STAG, F_KNEE)
        p = p.lerp(pel + Vector((g * 0.14, 0.40, GZ + 0.12 - pel.z)), k2)
        pitch = pitch + (95.0 - pitch) * k2
        k3 = K.ease(t, F_DOWN - 0.04, F_REST)
        lie = Vector((g * 0.14, 0.84, GZ + 0.15 - pel.z)) if s != F_STEP else Vector((g * 0.22, 0.60, GZ + 0.27 - pel.z))
        p = p.lerp(pel + lie, k3)
        pitch = pitch + ((100.0 if s != F_STEP else 150.0) - pitch) * k3
        kk = K.ease(t, F_TRIP, F_STAG)
        c[f"foot_{s}"], c[f"foot_{s}_pitch"] = p, pitch
        c[f"foot_{s}_yaw"], c[f"toe_{s}"] = yaw0 * (1.0 - kk), toe0 * (1.0 - kk)
        c[f"knee_{s}"] = qp @ Vector((0.0, -1.0, 0.05))
    off, gk = Vector(f_hand_r(t)), F_GROUND_R(t)

    def at_r(S):
        H = S + off
        H.z = H.z + (GZ + 0.05 - H.z) * gk
        return H
    c["hand_r_at"] = at_r
    c["elbow_r"] = Vector((-0.9, 0.1, -0.4))
    kf = K.ease(t, F_B0, F_STAG)
    c["hand_r_F"] = tuple(Vector((0.0, -0.3, -1.0)).lerp(Vector((-0.2, -1.0, -0.3)), kf))
    c["hand_r_D"] = tuple(Vector((-1.0, 0.0, 0.0)).lerp(Vector((0.0, 0.2, 1.0)), kf))
    c["fingers_r"], c["thumb_r"] = 0.2 + 0.2 * K.ease(t, F_KNEE, F_REST), (0.15, 0.2, 0.15)
    return c


def fall_bat(t, S):
    k = K.ease(t, F_B0 + 0.04, F_STAG)
    H = (S + Vector((0.05, -0.08, -0.45))).lerp(S + Vector((0.08, -0.45, -0.25)), k)
    u = CARRY_U.lerp(Vector((0.05, -0.7, -0.7)).normalized(), k).normalized()
    kg = K.ease(t, F_KNEE, F_DOWN - 0.02)
    if kg > 0.0:
        Hg, ug = wrist_on_turf(S, 0.46, 0.08, h=0.14)
        H, u = H.lerp(Hg, kg), u.lerp(ug, kg).normalized()
    return H, u


toe = bake_move("fall", F_END, F_PROF, F_B0, F_TRIP, fall_ctrl, fall_bat)
finish_meta("fall", F_END, toe, extra={"knees": F_KNEE})
RT.cleanup()

# ------------------------------------------------------------------------------------------------ rage
# Given out wrongly (the user's list, 22 December 2026: "the batter must throw his bat brutally on the ground, slap his
# forehead, must be very angry"). Standing with the bat in both hands, staring at the umpire; the bat up over his head
# and slammed down onto the turf in front of him as he steps into it, let go at R_REL; bent over it, then a slap on the
# helmet's peak with his head thrown back, the other hand on his hip; both hands on hips, shaking his head; a glare at
# the umpire. From the release the bat flies by itself: rage.bat in batter.json holds the socket's armature-space
# matrices from there, for the runtime to take the bat off his hand and move it.
import ucb.react as R
importlib.reload(R)
R_STILL, R_UP, R_TOP = 0.22, 0.60, 0.74
R_REL = 26 / FPS                                  # on a frame: the matrices either side of it start the bat's flight
R_DOWN, R_SLAP, R_HOLD, R_HIPS, R_GLARE, R_END = 1.10, 1.42, 1.80, 2.25, 2.70, 3.20
UMP_B = Vector((21.5, 0.4, 1.75))                 # the umpire at the bowler's end
AN.apply_pose(rig, STANCE)
FINGERS_R = [n.name for n in rig.data.bones["hand_r"].children_recursive]
GRIP_ROT_R = {n: P[n].rotation_quaternion.copy() for n in FINGERS_R}
R_HANDS = R.Hands(rig, b, meshes)
X0, Y0 = PEL0.x, PEL0.y
STAND = b.pel.z - 0.03
L_ST, R_ST = Vector((X0 + 0.17, Y0 + 0.02, ANK)), Vector((X0 - 0.17, Y0 + 0.05, ANK))
L_FW = L_ST + Vector((0.03, -0.27, 0.0))           # the front foot steps into the slam
r_pel = AN.Curve([(0.0, (X0, Y0, STAND)), (R_STILL, (X0, Y0, STAND)), (R_UP, (X0, Y0 + 0.04, STAND + 0.015)),
                  (R_TOP, (X0, Y0 - 0.06, STAND - 0.03)), (R_REL, (X0, Y0 - 0.15, STAND - 0.12)),
                  (R_DOWN, (X0, Y0 - 0.16, STAND - 0.14)), (R_SLAP, (X0, Y0 - 0.11, STAND - 0.03)),
                  (R_HOLD, (X0, Y0 - 0.10, STAND - 0.02)), (R_HIPS, (X0, Y0 - 0.10, STAND - 0.035)),
                  (R_END, (X0, Y0 - 0.10, STAND - 0.03))])
r_prot = AN.Curve([(0.0, (14.0, 0.0, 0.0)), (R_STILL, (14.0, 0.0, 0.0)), (R_UP, (2.0, -6.0, 0.0)),
                   (R_TOP, (0.0, 4.0, 0.0)), (R_REL, (-2.0, 20.0, 0.0)), (R_DOWN, (-2.0, 24.0, 0.0)),
                   (R_SLAP, (4.0, -2.0, 0.0)), (R_HOLD, (4.0, -6.0, 0.0)), (R_HIPS, (6.0, 6.0, 0.0)),
                   (R_GLARE, (16.0, 0.0, 0.0)), (R_END, (18.0, 0.0, 0.0))])
r_srot = AN.Curve([(0.0, (16.0, 2.0, 0.0)), (R_STILL, (16.0, 2.0, 0.0)), (R_UP, (0.0, -14.0, 0.0)),
                   (R_TOP, (0.0, -6.0, 0.0)), (R_REL, (0.0, 30.0, 0.0)), (R_DOWN, (0.0, 34.0, 0.0)),
                   (R_SLAP, (6.0, -10.0, 0.0)), (R_HOLD, (6.0, -16.0, 0.0)), (R_HIPS, (4.0, 12.0, 0.0)),
                   (R_GLARE, (18.0, 0.0, 0.0)), (R_END, (20.0, 0.0, 0.0))])
GROUND_IN_FRONT = Vector((X0 + 0.1, Y0 - 1.4, b.ground))
r_look = AN.Curve([(0.0, UMP_B), (R_STILL, UMP_B), (R_UP - 0.12, Vector((X0 + 0.2, Y0 - 3.0, 1.0))),
                   (R_TOP, GROUND_IN_FRONT), (R_DOWN, GROUND_IN_FRONT + Vector((0.0, 0.15, 0.0))),
                   (R_SLAP - 0.12, Vector((X0 + 0.4, Y0 - 4.0, 1.6))), (R_SLAP, Vector((X0 + 0.3, Y0 - 3.0, 4.2))),
                   (R_HOLD, Vector((X0 + 0.3, Y0 - 2.0, 5.0))), (R_HIPS, Vector((X0 + 0.3, Y0 - 1.6, b.ground))),
                   (R_GLARE, UMP_B), (R_END, UMP_B)])
r_lfoot = AN.Curve([(0.0, (*L_ST, 12.0, 0.0)), (0.62, (*L_ST, 12.0, 0.0)),
                    (0.70, (*(L_ST + Vector((0.01, -0.13, 0.07))), 9.0, 10.0)), (0.78, (*L_FW, 6.0, 0.0)),
                    (R_END, (*L_FW, 6.0, 0.0))])
# before the release: the left wrist from the left shoulder (both hands towards the middle, so the bottom hand reaches
# the handle), the bat's toe direction, the elbows' poles; one key past the release keeps the slam moving through it
r_loff = AN.Curve([(0.0, (-0.10, -0.30, -0.40)), (R_STILL, (-0.10, -0.30, -0.40)), (R_UP, (-0.16, 0.02, 0.38)),
                   (R_TOP, (-0.16, -0.22, 0.32)), (R_REL, (-0.16, -0.36, -0.20)), (R_REL + 0.07, (-0.16, -0.30, -0.36))])
r_u = AN.Curve([(0.0, (0.08, -0.30, -1.0)), (R_STILL, (0.08, -0.30, -1.0)), (R_UP, (0.0, 0.55, 0.84)),
                (R_TOP, (0.0, -0.25, 0.97)), (R_REL, (0.0, -0.66, -0.75)), (R_REL + 0.07, (0.0, -0.2, -1.0))])
r_pole = AN.Curve([(0.0, (0.6, 0.3, -0.7)), (R_STILL, (0.6, 0.3, -0.7)), (R_UP, (0.7, -0.5, 0.3)),
                   (R_TOP, (0.7, -0.3, 0.0)), (R_REL, (0.6, 0.2, -0.6))])


def rage_trunk(t):
    shake = (math.sin(2 * math.pi * 1.6 * (t - R_HIPS)) * K.ease(t, R_HIPS - 0.1, R_HIPS + 0.1)
             * (1.0 - K.ease(t, R_GLARE - 0.25, R_GLARE)))
    lf = r_lfoot(t)
    c = {"pelvis": Vector(r_pel(t)), "pelvis_rot": tuple(r_prot(t)), "spine_rot": tuple(r_srot(t)),
         "look": Vector(r_look(t)) + Vector((0.6 * shake, 0.0, 0.0)),
         "foot_l": Vector(lf[:3]), "foot_l_yaw": lf[3], "foot_l_pitch": lf[4], "toe_l": -lf[4],
         "foot_r": R_ST, "foot_r_yaw": -14.0, "foot_r_pitch": 0.0, "toe_r": 0.0,
         "knee_l": Vector((0.3, -1.0, 0.1)), "knee_r": Vector((-0.3, -1.0, 0.1))}
    return c


def bat_now():
    AN.upd()
    return rig.matrix_world.inverted() @ sock.matrix_world


def rage_hold(t):
    """Before the release: the trunk and legs, the bat in the left hand, the right hand on its handle."""
    err = K.solve(rig, rage_trunk(t))
    H = P["upperarm_l"].head + Vector(r_loff(t))
    u = Vector(r_u(t)).normalized()
    pl = Vector(r_pole(t))
    for _ in range(5):
        hold_bat(H, u, pl)
        MB = bat_now()
        d = (MB @ G["r"]).translation - P["upperarm_r"].head
        over = d.length - ARM["r"] * 0.97
        if over <= 0.0:
            break
        H = H - d.normalized() * (over + 0.002)    # both hands in, so the bottom one reaches the handle
    MH = MB @ G["r"]
    err["hand_r"] = PO.two_bone_ik(rig, "upperarm_r", "lowerarm_r", MH.translation, Vector((-pl.x, pl.y, pl.z)))
    Rt = MH.to_quaternion()
    Rq = Rt @ P["hand_r"].matrix.to_quaternion().inverted()
    A = (P["lowerarm_r"].tail - P["lowerarm_r"].head).normalized()
    axis, ang = Rq.to_axis_angle()
    PO.rotate_world(rig, "lowerarm_r", Quaternion(A, axis.dot(A) * ang * 0.5))
    PO.rotate_world(rig, "hand_r", Rt @ P["hand_r"].matrix.to_quaternion().inverted())
    for n in FINGERS_R:
        P[n].rotation_quaternion = GRIP_ROT_R[n]
    AN.upd()
    return err


def hand_state(s, curl):
    """The posed hand as a hand target: (wrist, finger direction, back of the hand, elbow pole, curl)."""
    H, F, _Lh, D = PO.posed_hand_frame(rig, s)
    sh, el = P[f"upperarm_{s}"].head, P[f"lowerarm_{s}"].head
    return (P[f"hand_{s}"].head.copy(), F.copy(), D.copy(), (el - 0.5 * (sh + P[f"hand_{s}"].head)).normalized(), curl)


def ease_key(u, how):
    if how == "in":
        return u * u
    if how == "out":
        return 1.0 - (1.0 - u) * (1.0 - u)
    return AN.smooth01(u)


R_KEYS = {"l": [(R_REL, "rel"), (R_REL + 0.16, "fwd_down", "out"), (R_DOWN, "fwd_down"), (1.48, "side"), (1.78, "hip"),
                (R_END, "hip")],
          "r": [(R_REL, "rel"), (R_REL + 0.16, "fwd_down", "out"), (R_DOWN, "fwd_down"), (R_SLAP - 0.17, "chest"),
                (R_SLAP, "slap", "in"), (R_HOLD, "slap"), (R_HIPS, "hip"), (R_END, "hip")]}
REL_HANDS = {}


def rage_hand(s, t):
    keys = R_KEYS[s]
    get = lambda name: REL_HANDS[s] if name == "rel" else R_HANDS.at(name, s)
    for prev, cur in zip(keys, keys[1:]):
        if t <= cur[0]:
            u = max(0.0, (t - prev[0]) / (cur[0] - prev[0]))
            tgt = R._mix(get(prev[1]), get(cur[1]), ease_key(u, cur[2] if len(cur) > 2 else ""))
            if prev[1] == "rel":                 # the hands open as they let go
                tgt = tgt[:4] + (0.9 + (0.2 - 0.9) * K.ease(t, R_REL, R_REL + 0.12),)
            return tgt
    return get(keys[-1][1])


poses, SOCK, worst = [], {}, {}
for i in range(int(round(R_END * FPS)) + 1):
    t = i / FPS
    if t <= R_REL + 1e-6:
        err = rage_hold(t)
        SOCK[i] = bat_now()
        if abs(t - R_REL) < 1e-6:
            REL_HANDS.update({s: hand_state(s, 0.9) for s in "lr"})
    else:
        c = rage_trunk(t)
        K.solve(rig, c)                       # the trunk first: the hand targets ride on the head, chest and hips
        for s in "lr":
            R.hand_controls(c, s, rage_hand(s, t))
        err = K.solve(rig, c)
    for k, v in err.items():
        if v > worst.get(k, (0.0, 0.0))[0]:
            worst[k] = (v, t)
    AN.upd()
    poses.append(AN.capture(rig))
act_rage = AN.bake(rig, "rage", poses)
print(f"CLIP rage: {len(poses)} frames; IK misses > 4 mm:",
      {k: (round(v, 3), round(tt, 2)) for k, (v, tt) in worst.items() if v > 0.004} or "none")

# the bat's flight from the release: its mesh (in the socket's frame) to lie flat at the end
before_objs = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(C.PUBLIC, "props", "bat.glb"))
new_objs = list(set(bpy.data.objects) - before_objs)
for o in new_objs:
    if o.parent is None:
        o.parent = sock
        o.matrix_parent_inverse = Matrix.Identity(4)
        o.location = (0, 0, 0)
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = (1, 0, 0, 0)
        o.scale = (1, 1, 1)
AN.upd()
SOCK_INV = sock.matrix_world.inverted()
BAT_VERTS = []
for o in new_objs:
    if o.type == "MESH":
        Mo = SOCK_INV @ o.matrix_world
        BAT_VERTS += [Mo @ v.co for v in o.data.vertices]
for o in new_objs:
    bpy.data.objects.remove(o, do_unlink=True)
i_rel = int(round(R_REL * FPS))
flight, t_rest = R.fling(SOCK[i_rel - 1], SOCK[i_rel], 1.0 / FPS, b.ground, BAT_VERTS, R_END - R_REL)
BAT_PATH = []
for tt, M in flight:
    if tt > t_rest + 0.25:
        break
    q = M.to_quaternion()
    BAT_PATH.append([round(R_REL + tt, 4), *(round(x, 4) for x in M.to_translation()), *(round(x, 5) for x in q)])
top = max(r[3] for r in BAT_PATH)
print(f"BAT flight: {len(BAT_PATH)} samples, rests at {R_REL + t_rest:.2f} s, highest {top:.2f} m, "
      f"lies at {tuple(BAT_PATH[-1][1:4])}")
RAGE_META = {"duration": R_END, "release": round(R_REL, 4), "slap": R_SLAP, "bat_rest": round(R_REL + t_rest, 4),
             "bat": BAT_PATH, "bat_frame": "armature space: [t, x, y, z, qw, qx, qy, qz] of the bat socket"}
rig.animation_data.action = act
for m in meshes:
    m.hide_viewport = False

# where the ball meets the pad: the front of the shin at impact (the left for the defence and the leave, the right
# for the back-foot defence)
toward_bowler = Vector((1.0, -0.1, 0.0)).normalized()


def pad_point(action, t_imp, side):
    rig.animation_data.action = action
    sc.frame_set(1 + int(round(t_imp * FPS)))
    calf = P[f"calf_{side}"]
    pt = calf.head.lerp(calf.tail, 0.42) + toward_bowler * 0.12
    toe = (rig.matrix_world.inverted() @ sock.matrix_world).translation
    print(f"PAD point at impact ({action.name})", tuple(round(c, 3) for c in pt), "| bat toe",
          tuple(round(c, 3) for c in toe))
    return [round(c, 4) for c in pt]


pad_pt = pad_point(act, T_IMP, "l")
pad_leave = pad_point(act_leave, T_IMP, "l")
pad_back = pad_point(act_back, B_IMP, "r")
pad_lunge = pad_point(act_lunge, T_IMP, "l")
meta = {
    "fps": FPS,
    "clips": {"defence": {"duration": (N - 1) / FPS, "impact": T_IMP, "pad_point": pad_pt, "front_lands": T_LAND},
              "leave": {"duration": T_END, "impact": T_IMP, "pad_point": pad_leave, "front_lands": T_LAND},
              "back": {"duration": B_END, "impact": B_IMP, "pad_point": pad_back, "front_lands": B_LAND},
              "lunge": {"duration": T_END, "impact": T_IMP, "pad_point": pad_lunge, "front_lands": T_LAND,
                        "foot_down": L_DOWN},
              "drive": {"duration": D_END, "contact": D_IMP, "front_lands": D_LAND}},
    "frame": "armature space: faces -Y, bowler at +X",
}
meta["clips"].update(RUN_META)
meta["clips"]["rage"] = RAGE_META
rig.animation_data.action = act
if EXPORT:
    out = os.path.join(C.PUBLIC, "players", "batter.glb")
    EX.export_glb(rig, meshes + [sock], out, animations=True)
    with open(os.path.join(C.PUBLIC, "players", "batter.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "batter_anim.blend"))

if "--sheet-rage" in argv:
    before_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(C.PUBLIC, "props", "bat.glb"))
    bat_objs = list(set(bpy.data.objects) - before_objs)
    holder = bpy.data.objects.new("bat_holder", None)
    sc.collection.objects.link(holder)
    for o in bat_objs:
        if o.parent is None:
            o.parent = holder
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.location = (0, 0, 0)
            o.rotation_mode = "QUATERNION"
            o.rotation_quaternion = (1, 0, 0, 0)

    def place_bat(_act, t):
        AN.upd()
        if t < R_REL - 1e-6:
            holder.matrix_world = sock.matrix_world.copy()
            return
        row = min(BAT_PATH, key=lambda r: abs(r[0] - t)) if t <= BAT_PATH[-1][0] else BAT_PATH[-1]
        M = Quaternion(row[4:8]).to_matrix().to_4x4()
        M.translation = Vector(row[1:4])
        holder.matrix_world = rig.matrix_world @ M

    shots = []
    for i, t in enumerate((0.0, 0.35, R_UP, R_TOP, R_REL, R_REL + 0.07, R_REL + 0.2, 1.25, R_SLAP, 1.7, 2.35, 3.1)):
        shots.append((act_rage, t, f"a_front_{i:02d}", ((X0 + 0.9, Y0 - 5.0, 1.3), (X0, Y0 - 0.6, 0.8), 38)))
        shots.append((act_rage, t, f"b_side_{i:02d}", ((X0 + 5.2, Y0 - 1.2, 1.4), (X0, Y0 - 0.6, 0.8), 38)))
    out_dir = os.path.join("D:/Tools/tmp/anim", "batter_rage")
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
    R.sheet(rig, meshes, shots, out_dir, before=place_bat)

if "--sheet-runs" in argv:
    # the run-out clips (slide, dive, fall): from his right (the crease camera's side) and from ahead, the bat on its
    # socket
    before_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(C.PUBLIC, "props", "bat.glb"))
    for o in set(bpy.data.objects) - before_objs:
        if o.parent is None:
            o.parent = sock
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.location = (0, 0, 0)
            o.rotation_mode = "QUATERNION"
            o.rotation_quaternion = (1, 0, 0, 0)
    which = [a for a in argv if a.startswith("--only=")]
    names = which[0].split("=", 1)[1].split(",") if which else ["slide", "dive", "fall"]
    TIMES = {"slide": (0.0, 0.3, 0.45, 0.7, 1.1, 1.4, 1.6, 1.95),
             "dive": (0.12, 0.3, 0.38, 0.46, 0.56, 0.7, 0.9, 1.2, 1.5, 1.85),
             "fall": (0.2, 0.3, 0.38, 0.46, 0.54, 0.62, 0.74, 0.9, 1.1, 1.85)}
    for name in names:
        act = bpy.data.actions[name]
        shots = []
        for i, t in enumerate(TIMES[name]):
            pel = RUN_POSES[name][min(len(RUN_POSES[name]) - 1, int(round(t * FPS)))]["pelvis"]
            shots.append((act, t, f"a_side_{i:02d}", ((pel.x - 4.4, pel.y - 0.4, GZ + 0.9), (pel.x, pel.y - 0.6, GZ + 0.45), 40)))
            shots.append((act, t, f"b_front_{i:02d}", ((pel.x + 2.6, pel.y - 4.6, GZ + 1.3), (pel.x, pel.y - 0.5, GZ + 0.5), 40)))
        out_dir = os.path.join("D:/Tools/tmp/anim", f"run_{name}")
        os.makedirs(out_dir, exist_ok=True)
        for f in os.listdir(out_dir):
            os.remove(os.path.join(out_dir, f))
        R.sheet(rig, meshes, shots, out_dir, res=(300, 300))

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
