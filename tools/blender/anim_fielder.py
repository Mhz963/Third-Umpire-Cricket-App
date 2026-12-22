"""Fielder clips (armature space: the fielder faces -Y, his left is +X).

Retargeted from the Quaternius Universal Animation Library (CC0), in place, feet re-planted on the turf:
  'idle'   standing between balls (Idle_Loop)            'walk'  walking in with the bowler (Walk_Loop)
  'jog'    jogging back to position (Jog_Fwd_Loop)        'run'   sprinting after the ball (Sprint_Loop)
Keyed on the IK solver:
  'ready'  set position as the ball is bowled: knees bent, weight forward, hands low (1 s loop)
  'catch'  from ready: hands up, fingers up, the catch at chest height, give, ball brought down (1.4 s)
  'throw'  overarm return to the keeper: side-on turn, stride, whip, follow-through (1.5 s, root moves forward)
  'dive_r' / 'dive_l'  full-length dive to his right / left, arms out, landing on his side (1.8 s)

Clip lengths, the in-place speeds of the loops (m/s the root must move to keep the feet planted), the catch and
release times and each clip's root displacement go to fielder.json for the runtime.

blender -b --python tools/blender/anim_fielder.py -- [--no-export]"""
import sys, os, json, math, importlib
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector, Quaternion
import ucb.common as C
import ucb.anim as AN
import ucb.pose as PO
import ucb.clips as K
import ucb.export as EX
for m in (C, AN, PO, K, EX):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
EXPORT = "--no-export" not in argv
ROLE = next((a.split("=", 1)[1] for a in argv if a.startswith("--role=")), "fielder")
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
rig, meshes, b = K.open_role(ROOT, ROLE)
V, ease = K.V, K.ease
TAU = 2 * math.pi
P = rig.pose.bones
BATTER = V(0.0, -25.0, 0.8)
meta = {"fps": K.FPS, "clips": {}, "frame": "armature space: faces -Y; root offsets in metres"}

# ------------------------------------------------------------------------------------------------ retargeted
RT = AN.Retarget(rig, os.path.join(ROOT, "art", "src", "quaternius", "UAL1_Standard.glb"))
def retarget(name, src, time_scale=1.0, damp=1.0):
    """Bake a source loop in place. damp scales the pelvis's vertical bob (the UAL runs bounce far more than a
    cricketer does); the legs keep the source's footfalls by IK."""
    z_mean, z0, z1 = K.pelvis_bob(RT, src)
    RT.use(src)
    f0, f1 = (float(x) for x in RT.frames)
    dur = (f1 - f0) / RT.fps / time_scale
    n = max(2, int(round(dur * K.FPS)))
    poses = []
    for i in range(n + 1):
        K.sample_damped(rig, RT, f0 + (f1 - f0) * i / n, z_mean, damp)
        for s in "lr":
            K.replant(rig, b, s)
        poses.append(AN.capture(rig))
    poses[-1] = poses[0]
    act = AN.bake(rig, name, poses)
    speed = 0.0
    if "Loop" in src and src not in ("Idle_Loop",):
        _p, sl, _z, _y = RT.foot_contacts(src, "l")
        _p, sr, _z, _y = RT.foot_contacts(src, "r")
        speed = abs(0.5 * (sl + sr)) * RT.k * time_scale
    meta["clips"][name] = {"loop": True, "duration": round(n / K.FPS, 4), "speed": round(speed, 3), "source": src}
    print(f"CLIP {name}: {src} retargeted, {n} frames, in-place speed {speed:.2f} m/s, bob {z1 - z0:.3f} m x{damp}")
    return act


acts = [
    retarget("idle", "Idle_Loop"),
    retarget("walk", "Walk_Loop"),
    retarget("jog", "Jog_Fwd_Loop", damp=0.4),
    retarget("run", "Sprint_Loop", damp=0.5),
]
RT.cleanup()


# ------------------------------------------------------------------------------------------------ keyed
def feet(spread=0.24, yaw=12.0, heel=8.0, y=0.0):
    c = {}
    for s in "lr":
        g = b.sgn[s]
        ball = V(g * (spread + 0.01), y - 0.11, b.ball[s].z)
        c[f"foot_{s}"] = AN.ankle_for_ball(rig, s, ball, g * yaw, heel)
        c[f"foot_{s}_yaw"], c[f"foot_{s}_pitch"], c[f"toe_{s}"] = g * yaw, heel, -heel
        c[f"knee_{s}"] = V(0.35 * g, -1.0, 0.0)
    return c


def ready_ctrl(t, bounce=1.0):
    w = math.sin(TAU * t) * bounce
    c = {"pelvis": V(0.0, 0.06, 0.745 + 0.006 * w), "pelvis_rot": (0.0, 22.0, 0.0),
         "spine_rot": (0.0, 15.0 - 1.0 * w, 0.0), "look": BATTER}
    c.update(feet())
    for s in "lr":
        g = b.sgn[s]
        c[f"hand_{s}"] = V(g * 0.2, -0.40, 0.66 + 0.004 * w)
        c[f"hand_{s}_F"], c[f"hand_{s}_D"] = (0.1 * g, -0.4, -0.9), (0.0, 0.9, -0.4)
        c[f"elbow_{s}"] = V(g, 0.5, 0.0)
        c[f"fingers_{s}"], c[f"thumb_{s}"] = 0.3, (0.2, 0.25, 0.2)
    return c


def ready(t):
    return ready_ctrl(t)


T_CATCH = 0.5


def catch(t):
    c = ready_ctrl(t, bounce=1.0 - ease(t, 0.0, 0.15))
    k_up = ease(t, 0.12, T_CATCH - 0.04)
    k_give = ease(t, T_CATCH, T_CATCH + 0.25)
    k_down = ease(t, T_CATCH + 0.35, 1.3)
    c["pelvis"] = c["pelvis"].lerp(V(0.0, 0.03, 0.83), k_up).lerp(V(0.0, 0.02, 0.87), k_down)
    c["pelvis_rot"] = (0.0, 22.0 - 14.0 * k_up - 4.0 * k_down, 0.0)
    c["spine_rot"] = (0.0, 15.0 - 10.0 * k_up + 6.0 * k_give - 6.0 * k_down, 0.0)
    for s in "lr":
        g = b.sgn[s]
        c.update({f"foot_{s}": c[f"foot_{s}"], })
        meet = V(g * 0.045, -0.43, 1.17)
        give = V(g * 0.04, -0.24, 1.06)
        held = V(g * 0.05, -0.26, 0.98)
        h = c[f"hand_{s}"].lerp(meet, k_up)
        h = h.lerp(give, k_give).lerp(held, k_down)
        c[f"hand_{s}"] = h
        F_up, D_up = Vector((0.08 * g, -0.25, 1.0)), Vector((-0.1 * g, 1.0, 0.25))
        F = Vector(c[f"hand_{s}_F"]).lerp(F_up, k_up).lerp(Vector((-0.6 * g, -0.4, 0.2)), k_down)
        D = Vector(c[f"hand_{s}_D"]).lerp(D_up, k_up).lerp(Vector((0.0, 0.3, -1.0)), k_down)
        c[f"hand_{s}_F"], c[f"hand_{s}_D"] = tuple(F), tuple(D)
        c[f"elbow_{s}"] = V(g, 0.4, -0.6)
        c[f"fingers_{s}"] = 0.3 - 0.15 * k_up + 0.75 * k_give
        c[f"thumb_{s}"] = (0.2 + 0.3 * k_give, 0.25 + 0.3 * k_give, 0.2 + 0.25 * k_give)
    ball = V(0.0, -6.0, 1.3).lerp(V(0.0, -0.43, 1.17), ease(t, 0.1, T_CATCH))
    c["look"] = BATTER.lerp(ball, ease(t, 0.05, 0.2)).lerp(V(0.0, -0.3, 0.95), k_give).lerp(V(0.0, -8.0, 1.0), k_down)
    return c


acts.append(K.bake_clip(rig, "ready", ready, 1.0, loop=True))
meta["clips"]["ready"] = {"loop": True, "duration": 1.0}
acts.append(K.bake_clip(rig, "catch", catch, 1.4))
meta["clips"]["catch"] = {"duration": 1.4, "catch": T_CATCH, "hands": [0.0, -0.43, 1.17]}

# ---- throw: side-on turn, stride towards the target (-Y), the arm whips over the top, follow-through
T_SET, T_PLANT, T_REL, T_END = 0.30, 0.46, 0.58, 1.5
STRIDE = 0.68
foot_keys = {   # (t, ankle xy, yaw, heel pitch)
    "l": [(0.0, (0.17, 0.0), 10, 0), (0.16, (0.15, -0.02), -50, 0), (0.30, (0.14, -0.10), -55, 5),
          (0.38, (0.12, -0.35), -40, -5), (T_PLANT, (0.10, -STRIDE), -30, 0), (T_END, (0.10, -STRIDE), -25, 0)],
    "r": [(0.0, (-0.17, 0.0), -10, 0), (0.12, (-0.10, 0.12), -85, 0), (T_PLANT, (-0.10, 0.12), -85, 10),
          (T_REL, (-0.10, 0.10), -80, 35), (0.72, (-0.12, -0.15), -40, 20), (0.86, (-0.18, -0.52), -15, 0),
          (T_END, (-0.20, -0.62), -10, 0)],
}
lift = {"l": [(0.0, 0.0), (0.30, 0.0), (0.37, 0.07), (T_PLANT, 0.0), (T_END, 0.0)],
        "r": [(0.0, 0.0), (0.06, 0.03), (0.12, 0.0), (T_REL, 0.0), (0.72, 0.14), (0.86, 0.0), (T_END, 0.0)]}
FK = {s: (AN.Curve([(k[0], k[1]) for k in foot_keys[s]]), AN.Curve([(k[0], k[2]) for k in foot_keys[s]]),
          AN.Curve([(k[0], k[3]) for k in foot_keys[s]]), AN.Curve(lift[s])) for s in "lr"}
pel_k = AN.Curve([(0.0, (0.0, 0.0, 0.87)), (0.16, (0.0, 0.05, 0.84)), (T_SET, (0.02, 0.03, 0.83)),
                  (T_PLANT, (0.03, -0.30, 0.80)), (T_REL, (0.02, -0.40, 0.79)), (0.80, (0.0, -0.52, 0.80)),
                  (T_END, (-0.04, -0.40, 0.87))])
rot_k = AN.Curve([(0.0, (0.0, 4.0, 0.0)), (0.16, (-55.0, 6.0, 0.0)), (T_SET, (-72.0, 4.0, -6.0)),
                  (T_PLANT, (-55.0, 8.0, -4.0)), (T_REL, (-12.0, 16.0, 2.0)), (0.80, (8.0, 22.0, 4.0)),
                  (T_END, (0.0, 8.0, 0.0))])
spine_k = AN.Curve([(0.0, (0.0, 6.0, 0.0)), (T_SET, (-22.0, -6.0, -10.0)), (T_PLANT, (-18.0, -2.0, -12.0)),
                    (T_REL, (22.0, 8.0, 6.0)), (0.80, (30.0, 34.0, 8.0)), (T_END, (4.0, 8.0, 0.0))])
hand_r_k = AN.Curve([(0.0, (-0.06, -0.24, 1.10)), (0.16, (-0.18, 0.05, 1.18)), (T_SET, (-0.30, 0.50, 1.42)),
                     (T_PLANT, (-0.25, 0.12, 1.55)), (T_REL - 0.05, (-0.22, -0.42, 1.62)), (T_REL, (-0.15, -0.75, 1.55)),
                     (0.70, (0.02, -1.00, 1.10)), (0.84, (0.26, -0.85, 0.80)), (T_END, (-0.24, -0.52, 0.86))])
hand_l_k = AN.Curve([(0.0, (0.06, -0.24, 1.10)), (0.16, (0.10, -0.30, 1.22)), (T_SET, (0.08, -0.55, 1.32)),
                     (T_PLANT, (0.10, -0.80, 1.30)), (T_REL, (0.22, -0.48, 1.08)), (0.80, (0.30, -0.42, 0.96)),
                     (T_END, (0.22, -0.48, 0.90))])


def throw(t):
    c = {"pelvis": pel_k(t), "pelvis_rot": tuple(rot_k(t)), "spine_rot": tuple(spine_k(t)),
         "look": V(0.0, -30.0, 1.3)}
    for s in "lr":
        xy, yaw, heel, up = (f(t) for f in FK[s])
        ank = V(xy[0], xy[1], b.ANK + up)
        if heel > 0.5:
            # heel lifting: keep the ball of the foot where it was
            ball_flat = ank + AN.foot_quat(yaw, 0)[0] @ (b.ball[s] - b.ank[s])
            ank = AN.ankle_for_ball(rig, s, ball_flat, yaw, heel)
        c[f"foot_{s}"], c[f"foot_{s}_yaw"], c[f"foot_{s}_pitch"], c[f"toe_{s}"] = ank, yaw, heel, -heel * 0.8
        c[f"knee_{s}"] = Quaternion(AN.UP, math.radians(yaw)) @ Vector((0.0, -1.0, 0.1))
    hr, hl = hand_r_k(t), hand_l_k(t)
    c["hand_r"], c["hand_l"] = hr, hl
    # throwing hand: ball in the fingers, palm facing the target at release, wrist snaps through
    k_rel = ease(t, T_PLANT, T_REL + 0.05)
    c["hand_r_F"] = tuple(Vector((0.1, 0.5, 1.0)).lerp(Vector((0.0, -0.9, 0.4)), k_rel).lerp(
        Vector((0.3, -0.2, -1.0)), ease(t, T_REL + 0.05, 0.84)))
    c["hand_r_D"] = tuple(Vector((-0.2, 1.0, -0.3)).lerp(Vector((0.0, 0.5, 0.9)), k_rel))
    c["elbow_r"] = V(-1.0, 0.4, 0.15).lerp(V(-0.6, 0.2, -0.8), ease(t, T_REL, 0.84))
    c["fingers_r"], c["index_r"], c["middle_r"] = 0.7, 0.45, 0.45
    c["thumb_r"] = (0.4, 0.5, 0.4)
    c["hand_l_F"] = tuple(Vector((0.0, -1.0, 0.1)).lerp(Vector((-0.2, -0.3, -1.0)), ease(t, T_PLANT, 0.8)))
    c["hand_l_D"] = (0.0, 0.0, 1.0)
    c["elbow_l"] = V(1.0, 0.0, -0.6)
    c["fingers_l"], c["thumb_l"] = 0.35, (0.2, 0.25, 0.2)
    if t < 0.12:     # ball held in both hands at the start
        c["fingers_l"] = 0.6
    return c


acts.append(K.bake_clip(rig, "throw", throw, T_END))
meta["clips"]["throw"] = {"duration": T_END, "release": T_REL, "root_end": [0.0, -0.62, 0.0]}

# ---- dive to his right (-X): load on the right leg, push off, fly horizontal with the arms out, land on the
# right side and slide, then lift the ball. dive_l is the exact mirror image.
D_LOAD, D_PUSH, D_AIR, D_LAND, D_SLIDE, D_SHOW, D_END = 0.12, 0.24, 0.40, 0.54, 0.78, 1.3, 1.8
r0 = ready_ctrl(0.0, bounce=0.0)
dive_k = {
    "pelvis": [(0.0, r0["pelvis"]), (D_LOAD, (-0.22, 0.04, 0.66)), (D_PUSH, (-0.55, -0.02, 0.64)),
               (D_AIR, (-1.05, -0.10, 0.52)), (D_LAND, (-1.32, -0.14, 0.20)), (D_SLIDE, (-1.52, -0.15, 0.19)),
               (D_SHOW, (-1.52, -0.15, 0.19)), (D_END, (-1.50, -0.12, 0.21))],
    "pelvis_rot": [(0.0, (0.0, 22.0, 0.0)), (D_LOAD, (2.0, 18.0, -12.0)), (D_PUSH, (6.0, 12.0, -40.0)),
                   (D_AIR, (8.0, 10.0, -78.0)), (D_LAND, (8.0, 14.0, -88.0)), (D_SLIDE, (8.0, 16.0, -90.0)),
                   (D_SHOW, (8.0, 16.0, -90.0)), (D_END, (8.0, 10.0, -84.0))],
    "spine_rot": [(0.0, (0.0, 15.0, 0.0)), (D_LOAD, (0.0, 10.0, -8.0)), (D_PUSH, (0.0, 4.0, -12.0)),
                  (D_AIR, (0.0, -4.0, -8.0)), (D_LAND, (0.0, -8.0, -4.0)), (D_SHOW, (0.0, -8.0, -4.0)),
                  (D_END, (0.0, -14.0, -2.0))],
    "hand_l": [(0.0, r0["hand_l"]), (D_LOAD, (0.0, -0.42, 0.82)), (D_PUSH, (-0.70, -0.40, 0.92)),
               (D_AIR, (-1.75, -0.38, 0.62)), (D_LAND, (-2.05, -0.40, 0.20)), (D_SLIDE, (-2.20, -0.40, 0.18)),
               (D_SHOW, (-2.20, -0.40, 0.18)), (D_END, (-2.02, -0.35, 0.14))],
    "hand_r": [(0.0, r0["hand_r"]), (D_LOAD, (-0.30, -0.40, 0.74)), (D_PUSH, (-0.90, -0.40, 0.86)),
               (D_AIR, (-1.85, -0.40, 0.55)), (D_LAND, (-2.10, -0.45, 0.10)), (D_SLIDE, (-2.26, -0.45, 0.09)),
               (D_SHOW - 0.2, (-2.20, -0.48, 0.12)), (D_SHOW, (-2.05, -0.58, 0.42)), (D_END, (-1.95, -0.66, 0.56))],
    "foot_l": [(0.0, r0["foot_l"]), (D_LOAD, r0["foot_l"]), (D_PUSH, (0.02, 0.02, 0.20)), (D_AIR, (-0.15, 0.15, 0.55)),
               (D_LAND, (-0.40, -0.08, 0.24)), (D_SLIDE, (-0.58, -0.12, 0.22)), (D_END, (-0.58, -0.12, 0.22))],
    "foot_r": [(0.0, r0["foot_r"]), (D_LOAD, (-0.50, -0.06, b.ANK)), (D_PUSH, (-0.52, -0.06, b.ANK + 0.03)),
               (D_AIR, (-0.35, 0.05, 0.40)), (D_LAND, (-0.45, 0.02, 0.07)), (D_SLIDE, (-0.62, 0.0, 0.06)),
               (D_END, (-0.62, 0.0, 0.06))],
    "foot_l_roll": [(0.0, 0.0), (D_LOAD, 0.0), (D_LAND, -80.0), (D_END, -82.0)],
    "foot_r_roll": [(0.0, 0.0), (D_PUSH, 0.0), (D_LAND, -82.0), (D_END, -84.0)],
    "foot_l_pitch": [(0.0, 8.0), (D_LOAD, 15.0), (D_PUSH, 40.0), (D_LAND, 30.0), (D_END, 30.0)],
    "foot_r_pitch": [(0.0, 8.0), (D_LOAD, 0.0), (D_PUSH, 35.0), (D_AIR, 45.0), (D_LAND, 30.0), (D_END, 30.0)],
    "look": [(0.0, BATTER), (D_LOAD, (-2.4, -0.9, 0.7)), (D_LAND, (-2.5, -0.6, 0.2)), (D_SHOW, (-2.3, -0.6, 0.3)),
             (D_END, (-2.2, -0.8, 0.6))],
}
DIVE = K.Track(**dive_k)


def dive_r(t):
    c = DIVE(t)
    for s in "lr":
        g = b.sgn[s]
        c[f"foot_{s}_yaw"] = g * 12.0 * (1.0 - ease(t, 0.0, D_PUSH))
        c[f"toe_{s}"] = -c[f"foot_{s}_pitch"] * 0.6
        c[f"knee_{s}"] = V(0.35 * g * (1.0 - ease(t, 0.0, D_AIR)), -1.0, 0.0)
        c[f"elbow_{s}"] = V(g * (1.0 - ease(t, 0.0, D_PUSH)), 0.6, -0.4 * ease(t, 0.0, D_AIR))
        k = ease(t, 0.0, D_PUSH)
        c[f"hand_{s}_F"] = tuple(Vector((0.1 * g, -0.4, -0.9)).lerp(Vector((-1.0, -0.15, 0.0)), k))
        c[f"hand_{s}_D"] = tuple(Vector((0.0, 0.9, -0.4)).lerp(Vector((0.0, 0.6, 0.8 if s == "l" else -0.2)), k))
        c[f"fingers_{s}"], c[f"thumb_{s}"] = 0.3 + 0.4 * ease(t, D_LAND, D_SLIDE), (0.2, 0.25, 0.2)
    return c


acts.append(K.bake_clip(rig, "dive_r", dive_r, D_END))
acts.append(K.bake_clip(rig, "dive_l", lambda t: K.mirror(dive_r(t)), D_END))
meta["clips"]["dive_r"] = {"duration": D_END, "land": D_LAND, "reach": [-2.26, -0.45, 0.09], "root_end": [-1.5, -0.12, 0.0]}
meta["clips"]["dive_l"] = {"duration": D_END, "land": D_LAND, "reach": [2.26, -0.45, 0.09], "root_end": [1.5, -0.12, 0.0]}

# ---- appeals: from the ready position up onto the toes with both arms high ('appeal'), or the right arm up with the
# index finger raised and the left out wide ('appeal_one'); held while the shout goes up, then down to standing
UMP_FAR = V(0.0, -40.0, 2.0)                     # the umpire at the far end, over the striker's head
A_UP, A_HOLD, A_DOWN, A_END = 0.32, 1.30, 1.85, 2.0


def make_appeal(one):
    r0 = ready_ctrl(0.0, bounce=0.0)
    stand = V(0.0, 0.0, b.pel.z - 0.025)
    hands = {}
    for s in "lr":
        g = b.sgn[s]
        sh = b.sh[s] + V(0.0, 0.06, 0.01)        # leaning back a touch at the top
        if one and s == "l":
            up = sh + Vector((0.95 * g, -0.30, 0.12)).normalized() * (0.95 * b.arm)
            F_up, D_up = Vector((g, -0.25, 0.1)), Vector((0.0, 0.1, 1.0))
        else:
            up = sh + Vector(((0.14 if one else 0.30) * g, -0.18, 1.0)).normalized() * (0.95 * b.arm)
            F_up, D_up = Vector((0.12 * g, -0.2, 1.0)), Vector((0.0, 1.0, 0.2))
        mid = sh + V(0.40 * g, -0.32, -0.12)
        down = b.side_hand(s, fwd=0.02)
        F_r, D_r = Vector(r0[f"hand_{s}_F"]), Vector(r0[f"hand_{s}_D"])
        F_d, D_d = Vector((0.08 * g, -0.12, -1.0)), Vector((g, 0.1, 0.0))
        hands[s] = (
            AN.Curve([(0.0, r0[f"hand_{s}"]), (A_UP * 0.5, mid), (A_UP, up), (A_HOLD, up),
                      (0.5 * (A_HOLD + A_DOWN), mid), (A_DOWN, down), (A_END, down)]),
            AN.Curve([(0.0, F_r), (A_UP * 0.5, F_r.lerp(F_up, 0.5)), (A_UP, F_up), (A_HOLD, F_up), (A_DOWN, F_d), (A_END, F_d)]),
            AN.Curve([(0.0, D_r), (A_UP * 0.5, D_r.lerp(D_up, 0.5)), (A_UP, D_up), (A_HOLD, D_up), (A_DOWN, D_d), (A_END, D_d)]),
        )

    def appeal(t):
        k_up = ease(t, 0.04, A_UP)
        k_down = ease(t, A_HOLD, A_DOWN)
        k = k_up * (1.0 - k_down)
        pump = math.sin(TAU * 2.3 * (t - A_UP)) * ease(t, A_UP, A_UP + 0.12) * (1.0 - ease(t, A_HOLD - 0.1, A_HOLD + 0.2))
        c = {"pelvis": r0["pelvis"].lerp(stand + V(0.0, 0.0, 0.03), k_up).lerp(stand, k_down),
             "pelvis_rot": (0.0, 22.0 - 25.0 * k_up + 5.0 * k_down, 0.0),
             "spine_rot": (0.0, 15.0 - 24.0 * k_up + 11.0 * k_down, 0.0),
             "look": BATTER.lerp(UMP_FAR, ease(t, 0.0, 0.25)).lerp(V(0.0, -15.0, 1.0), k_down)}
        c.update(feet(heel=8.0 + 14.0 * k - 8.0 * k_down))
        for s in "lr":
            g = b.sgn[s]
            H, F, D = hands[s]
            c[f"hand_{s}"] = H(t) + V(0.0, 0.0, 0.03 * pump)
            c[f"hand_{s}_F"], c[f"hand_{s}_D"] = tuple(F(t)), tuple(D(t))
            c[f"elbow_{s}"] = V(g, 0.5, 0.0).lerp(V(g, 0.25, -0.15), k).lerp(V(0.3 * g, 1.0, 0.0), k_down)
            c[f"fingers_{s}"] = 0.3 - 0.18 * k + 0.05 * k_down
            c[f"thumb_{s}"] = (0.2, 0.25, 0.2)
        if one:
            # the finger: the others curled into the palm, the thumb across them
            c["fingers_r"] = 0.3 + 1.0 * k
            c["index_r"] = 0.3 - 0.26 * k
            c["thumb_r"] = (0.2 + 0.35 * k, 0.25 + 0.4 * k, 0.2 + 0.35 * k)
        return c
    return appeal


acts.append(K.bake_clip(rig, "appeal", make_appeal(False), A_END))
acts.append(K.bake_clip(rig, "appeal_one", make_appeal(True), A_END))
meta["clips"]["appeal"] = {"duration": A_END, "up": A_UP, "down": A_HOLD}
meta["clips"]["appeal_one"] = {"duration": A_END, "up": A_UP, "down": A_HOLD}

# ---- angry, after a wrong not-out (the user's list, 22 December 2026: "the fielders must do angry reactions to the
# umpire"): from the end of the appeal, hands on his head, arms flung out at the umpire, then hands on hips, glaring
import ucb.react as R
importlib.reload(R)
UMP_REACT = V(0.0, -22.0, 1.7)
act_angry = K.bake_clip(rig, "angry", R.fuming(rig, b, meshes, make_appeal(False)(A_END), UMP_REACT), R.F_END)
acts.append(act_angry)
meta["clips"]["angry"] = {"duration": R.F_END, "from": "appeal"}

for m in meshes:
    m.hide_viewport = False
rig.animation_data.action = acts[0]
if EXPORT:
    EX.export_glb(rig, meshes, os.path.join(C.PUBLIC, "players", f"{ROLE}.glb"), animations=True)
    with open(os.path.join(C.PUBLIC, "players", f"{ROLE}.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", f"{ROLE}_anim.blend"))


def react_sheet(act, times, tag, front, side, tgt):
    """Stills of a reaction clip (front and side), for checking by eye: D:/Tools/tmp/anim/<tag>."""
    shots = []
    for i, t in enumerate(times):
        shots.append((act, t, f"a_front_{i:02d}", (front, tgt, 32)))
        shots.append((act, t, f"b_side_{i:02d}", (side, tgt, 32)))
    out_dir = os.path.join("D:/Tools/tmp/anim", tag)
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
    R.sheet(rig, meshes, shots, out_dir)


if "--sheet" in argv:
    react_sheet(act_angry, (0.0, 0.34, 0.8, 1.2, 1.5, 1.9, 2.45, 2.95), f"{ROLE}_angry",
                (1.5, -4.3, 1.45), (4.5, -0.4, 1.3), (0.0, 0.0, 1.05))
