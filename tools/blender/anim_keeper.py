"""Wicket-keeper clips, standing back to pace (armature space: the keeper faces -Y, towards the bowler).

'crouch'  low crouch on the balls of the feet as the bowler runs in, gloves together on the turf (2 s loop)
'keep'    from the crouch: rises with the delivery into a low half-crouch, takes the ball at knee-to-thigh height
          in front of him (gloves together, fingers down), gives with it, and stands up (2.2 s; the take at T_TAKE)
          -- where a ball that beats or edges the bat usually carries to a keeper standing back
'keep_hi' the same, taken at waist height (a ball that kicks up off the edge)
'stump'   standing up to spin: takes the ball outside off stump, sweeps the gloves into the bails (S_HIT), appeals

blender -b --python tools/blender/anim_keeper.py -- [--no-export]"""
import sys, os, json, math, importlib
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
import ucb.common as C
import ucb.anim as AN
import ucb.clips as K
import ucb.export as EX
for m in (C, AN, K, EX):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
EXPORT = "--no-export" not in argv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
rig, meshes, b = K.open_role(ROOT, "keeper")
V, ease = K.V, K.ease
TAU = 2 * math.pi
BOWLER = V(0.0, -34.0, 1.3)
SPREAD, YAW = 0.25, 24.0
CROUCH_GLOVES = V(0.0, -0.37, 0.25)
BALL = {s: V(b.sgn[s] * (SPREAD + 0.02), -0.11, b.ball[s].z) for s in "lr"}


def foot(s, pitch, toe=None):
    """Foot with the ball of the foot fixed on the turf; pitch lifts the heel (degrees)."""
    yaw = YAW * b.sgn[s]
    return {f"foot_{s}": AN.ankle_for_ball(rig, s, BALL[s], yaw, pitch), f"foot_{s}_yaw": yaw,
            f"foot_{s}_pitch": pitch, f"toe_{s}": -pitch if toe is None else toe,
            f"knee_{s}": V(0.55 * b.sgn[s], -1.0, 0.1)}


def gloves(centre, F, D, gap=0.095, elbow_out=1.0):
    """Both gloves either side of centre (little fingers together), fingers F, backs of the hands D."""
    c = {}
    for s in "lr":
        g = b.sgn[s]
        c[f"hand_{s}"] = Vector(centre) + V(g * gap * 0.5, 0.0, 0.0)
        c[f"hand_{s}_F"] = F
        c[f"hand_{s}_D"] = D
        c[f"elbow_{s}"] = V(g * elbow_out, 0.35, -0.2)
        c[f"fingers_{s}"] = 0.25
        c[f"thumb_{s}"] = (0.15, 0.2, 0.15)
    return c


def crouch_ctrl(t, breathe=1.0):
    br = math.sin(TAU * t / 2.0) * breathe
    c = {"pelvis": V(0.0, 0.12, 0.40 + 0.004 * br), "pelvis_rot": (0.0, 30.0, 0.0),
         "spine_rot": (0.0, 25.0 + 1.0 * br, 0.0), "look": BOWLER}
    for s in "lr":
        c.update(foot(s, 32.0))
    c.update(gloves(CROUCH_GLOVES + V(0.0, 0.0, 0.004 * br), (0.0, -0.35, -1.0), (0.0, 1.0, -0.35)))
    return c


def crouch(t):
    return crouch_ctrl(t)


T_RISE, T_SET, T_TAKE, T_GIVE, T_END = 0.25, 0.70, 1.05, 1.32, 2.2
# where the gloves meet the ball (a touch to his right): knee-to-thigh high for 'keep', waist high for 'keep_hi'
TAKES = {"keep": dict(take=V(-0.04, -0.47, 0.52), set_h=0.58, ready=V(0.0, -0.38, 0.46), lean=8.0),
         "keep_hi": dict(take=V(-0.04, -0.42, 0.86), set_h=0.68, ready=V(0.0, -0.36, 0.67), lean=0.0)}


def make_keep(take, set_h, ready, lean):
    def keep(t):
        return keep_pose(t, take, set_h, ready, lean)
    return keep


def keep_pose(t, TAKE, set_h, ready, lean):
    k_rise = ease(t, T_RISE, T_SET)
    k_up = ease(t, T_GIVE + 0.15, T_END - 0.1)
    c0 = crouch_ctrl(t, breathe=1.0 - k_rise)
    pel = c0["pelvis"].lerp(V(0.0, 0.07, set_h), k_rise)
    pel = pel.lerp(V(0.0, 0.03, 0.82), k_up)
    # the weight goes onto the front of the feet as the ball arrives, then back as he takes it
    pel += V(0.0, -0.025, 0.0) * ease(t, T_SET, T_TAKE - 0.1) * (1.0 - ease(t, T_TAKE, T_GIVE))
    pitch = 30.0 + (16.0 + lean - 30.0) * k_rise + (6.0 - 16.0 - lean) * k_up
    spine = 25.0 + (12.0 + lean - 25.0) * k_rise + (4.0 - 12.0 - lean) * k_up
    c = {"pelvis": pel, "pelvis_rot": (0.0, pitch, 0.0), "spine_rot": (0.0, spine, 0.0)}
    heel = 32.0 + (6.0 - 32.0) * k_rise + (0.0 - 6.0) * k_up
    heel += 8.0 * ease(t, T_SET, T_TAKE - 0.1) * (1.0 - ease(t, T_TAKE, T_GIVE))
    for s in "lr":
        c.update(foot(s, heel))
    # gloves: from the turf up to a ready position, out to the ball, give back towards the body, then to the chest
    give = TAKE + V(0.02, 0.20, 0.06 + 0.08 * (lean > 0))
    chest = V(0.0, -0.26, 1.02)
    F_dn, D_dn = (0.0, -0.35, -1.0), (0.0, 1.0, -0.35)
    if t < T_SET:
        g = gloves(CROUCH_GLOVES.lerp(ready, k_rise), F_dn, D_dn)
    elif t < T_TAKE:
        k = ease(t, T_SET + 0.1, T_TAKE)
        g = gloves(ready.lerp(TAKE, k), (0.0, -0.5 - 0.2 * k, -1.0), (0.0, 1.0, -0.5 - 0.2 * k))
    elif t < T_GIVE:
        k = ease(t, T_TAKE, T_GIVE)
        g = gloves(TAKE.lerp(give, k), (0.0, -0.7 + 0.3 * k, -1.0), (0.0, 1.0, -0.7 + 0.3 * k), gap=0.095 - 0.01 * k)
    else:
        k = ease(t, T_GIVE + 0.1, T_END - 0.15)
        g = gloves(give.lerp(chest, k), (0.0, -0.4 + 0.2 * k, -1.0 + 1.4 * k), (0.0, 1.0, -0.4 - 0.2 * k),
                   gap=0.085 - 0.01 * k)
    c.update(g)
    # eyes: the bowler, then the ball all the way into the gloves, then back up
    ball_eye = TAKE.lerp(V(0.0, -20.0, 0.9), max(0.0, (T_TAKE - t) / (T_TAKE - T_SET)))
    look = BOWLER.lerp(ball_eye, ease(t, T_SET - 0.1, T_SET + 0.1))
    c["look"] = look.lerp(V(0.0, -10.0, 1.2), ease(t, T_GIVE + 0.2, T_END - 0.1))
    return c


# ---- stumping, standing up to the stumps (spin): stays low, takes the ball outside off stump at knee height, lunges
# and sweeps the gloves into the bails, then stands and appeals to square leg with the ball held up.
STUMPS_Y = -0.76                                   # the stumps' line in front of him (root frame)
BAILS = V(0.0, STUMPS_Y, b.ground + 0.72)
S_RISE, S_SET, S_TAKE, S_HIT, S_END = 0.25, 0.62, 0.95, 1.12, 2.2
TAKE_S = V(-0.14, -0.40, 0.52)
SQUARE_LEG = V(16.0, -2.0, 1.6)


def stump(t):
    k_rise = ease(t, S_RISE, S_SET)
    k_lunge = ease(t, S_TAKE - 0.08, S_HIT) * (1.0 - ease(t, S_HIT + 0.15, S_HIT + 0.55))
    k_up = ease(t, S_HIT + 0.2, S_END - 0.6)
    c0 = crouch_ctrl(t, breathe=1.0 - k_rise)
    pel = c0["pelvis"].lerp(V(0.0, 0.09, 0.52), k_rise) + V(0.0, -0.24, 0.05) * k_lunge
    pel = pel.lerp(V(0.0, 0.0, 0.86), k_up)
    pitch = 30.0 + (22.0 - 30.0) * k_rise + 6.0 * k_lunge
    spine = 25.0 + (18.0 - 25.0) * k_rise + 4.0 * k_lunge
    heel = 32.0 + (14.0 - 32.0) * k_rise + 16.0 * k_lunge
    yaw = 28.0 * ease(t, S_HIT + 0.3, S_END - 0.5)
    c = {"pelvis": pel, "pelvis_rot": (yaw * 0.4, pitch + (4.0 - pitch) * k_up, 0.0),
         "spine_rot": (yaw * 0.6, spine + (2.0 - spine) * k_up, 0.0)}
    for s in "lr":
        c.update(foot(s, heel + (0.0 - heel) * k_up))
    ready = V(0.0, -0.40, 0.42)
    F_t, D_t = (0.0, -0.55, -1.0), (0.0, 1.0, -0.55)          # palms to the ball, fingers down
    hit = BAILS + V(0.0, 0.05, 0.08)                        # the palms meet the bails
    through = BAILS + V(0.0, -0.02, -0.04)
    if t < S_SET:
        c.update(gloves(CROUCH_GLOVES.lerp(ready, k_rise), (0.0, -0.35, -1.0), (0.0, 1.0, -0.35)))
    elif t < S_TAKE:
        c.update(gloves(ready.lerp(TAKE_S, ease(t, S_SET + 0.08, S_TAKE)), F_t, D_t))
    elif t < S_HIT + 0.08:
        k = ease(t, S_TAKE + 0.02, S_HIT)
        c.update(gloves(TAKE_S.lerp(hit, k).lerp(through, ease(t, S_HIT, S_HIT + 0.08)), F_t, D_t, gap=0.085))
    else:
        # the appeal: right glove (the ball) held high, the left out to the side
        k = ease(t, S_HIT + 0.12, S_HIT + 0.55)
        g = gloves(through, F_t, D_t, gap=0.085)
        for s in "lr":
            c[f"hand_{s}"] = g[f"hand_{s}"].lerp(V(-0.16, -0.10, 1.74) if s == "r" else V(0.40, -0.16, 1.10), k)
            up = Vector((0.0, -0.1, 1.0)) if s == "r" else Vector((0.5, -0.3, 0.8))
            c[f"hand_{s}_F"] = tuple(Vector(F_t).lerp(up, k))
            c[f"hand_{s}_D"] = tuple(Vector(D_t).lerp(Vector((0.0, 1.0, 0.1)), k))
            c[f"elbow_{s}"] = V(b.sgn[s] * 1.0, 0.35, -0.2).lerp(V(b.sgn[s] * 1.0, 0.2, -0.5), k)
            c[f"fingers_{s}"] = 0.25 + 0.35 * k if s == "r" else 0.25
            c[f"thumb_{s}"] = (0.15, 0.2, 0.15)
    ball_eye = TAKE_S.lerp(V(0.0, -18.0, 1.0), max(0.0, (S_TAKE - t) / (S_TAKE - S_SET)))
    look = BOWLER.lerp(ball_eye, ease(t, S_SET - 0.1, S_SET + 0.1))
    look = look.lerp(BAILS, ease(t, S_TAKE, S_TAKE + 0.06))
    c["look"] = look.lerp(SQUARE_LEG, ease(t, S_HIT + 0.2, S_HIT + 0.6))
    return c


# ---- the appeal (LBW, caught behind): up out of the half-crouch onto his toes, both gloves high, held, then down
UMP_K = V(0.0, -36.0, 2.0)
K_UP, K_HOLD, K_DOWN, K_END = 0.34, 1.35, 1.9, 2.1


def make_keeper_appeal():
    base = make_keep(**TAKES["keep"])(T_SET)
    pitch0, spine0 = base["pelvis_rot"][1], base["spine_rot"][1]
    stand = V(0.0, 0.02, b.pel.z - 0.03)
    hands = {}
    for s in "lr":
        g = b.sgn[s]
        sh = b.sh[s] + V(0.0, 0.05, 0.01)
        up = sh + Vector((0.26 * g, -0.2, 1.0)).normalized() * (0.95 * b.arm)
        mid = sh + V(0.38 * g, -0.34, -0.15)
        down = b.side_hand(s, fwd=0.04)
        F0, D0 = Vector(base[f"hand_{s}_F"]), Vector(base[f"hand_{s}_D"])
        F_up, D_up = Vector((0.12 * g, -0.2, 1.0)), Vector((0.0, 1.0, 0.2))
        F_d, D_d = Vector((0.08 * g, -0.12, -1.0)), Vector((g, 0.1, 0.0))
        hands[s] = (
            AN.Curve([(0.0, base[f"hand_{s}"]), (K_UP * 0.5, mid), (K_UP, up), (K_HOLD, up),
                      (0.5 * (K_HOLD + K_DOWN), mid), (K_DOWN, down), (K_END, down)]),
            AN.Curve([(0.0, F0), (K_UP * 0.5, F0.lerp(F_up, 0.5)), (K_UP, F_up), (K_HOLD, F_up), (K_DOWN, F_d), (K_END, F_d)]),
            AN.Curve([(0.0, D0), (K_UP * 0.5, D0.lerp(D_up, 0.5)), (K_UP, D_up), (K_HOLD, D_up), (K_DOWN, D_d), (K_END, D_d)]),
        )

    def appeal(t):
        k_up = ease(t, 0.04, K_UP)
        k_down = ease(t, K_HOLD, K_DOWN)
        k = k_up * (1.0 - k_down)
        pump = math.sin(TAU * 2.3 * (t - K_UP)) * ease(t, K_UP, K_UP + 0.12) * (1.0 - ease(t, K_HOLD - 0.1, K_HOLD + 0.2))
        c = {"pelvis": base["pelvis"].lerp(stand + V(0.0, 0.0, 0.03), k_up).lerp(stand, k_down),
             "pelvis_rot": (0.0, pitch0 + (-3.0 - pitch0) * k_up + 6.0 * k_down, 0.0),
             "spine_rot": (0.0, spine0 + (-8.0 - spine0) * k_up + 11.0 * k_down, 0.0),
             "look": Vector(base["look"]).lerp(UMP_K, ease(t, 0.0, 0.25)).lerp(V(0.0, -12.0, 1.2), k_down)}
        heel0 = 6.0
        for s in "lr":
            c.update(foot(s, heel0 * (1.0 - k_up) + 18.0 * k))
            g = b.sgn[s]
            H, F, D = hands[s]
            c[f"hand_{s}"] = H(t) + V(0.0, 0.0, 0.03 * pump)
            c[f"hand_{s}_F"], c[f"hand_{s}_D"] = tuple(F(t)), tuple(D(t))
            c[f"elbow_{s}"] = V(g, 0.35, -0.2).lerp(V(g, 0.25, -0.15), k).lerp(V(0.3 * g, 1.0, 0.0), k_down)
            c[f"fingers_{s}"] = 0.25 - 0.1 * k
            c[f"thumb_{s}"] = (0.15, 0.2, 0.15)
        return c
    return appeal


acts = [K.bake_clip(rig, "crouch", crouch, 2.0, loop=True),
        K.bake_clip(rig, "keep", make_keep(**TAKES["keep"]), T_END),
        K.bake_clip(rig, "keep_hi", make_keep(**TAKES["keep_hi"]), T_END),
        K.bake_clip(rig, "stump", stump, S_END),
        K.bake_clip(rig, "appeal", make_keeper_appeal(), K_END)]
meta = {"fps": K.FPS, "clips": {"crouch": {"loop": True},
                                **{k: {"rise": T_RISE, "take": T_TAKE, "take_point": [round(x, 3) for x in v["take"]]}
                                   for k, v in TAKES.items()},
                                "stump": {"take": S_TAKE, "take_point": [round(x, 3) for x in TAKE_S], "hit": S_HIT,
                                          "bails": [round(x, 3) for x in BAILS]},
                                "appeal": {"duration": K_END, "up": K_UP, "down": K_HOLD}},
        "frame": "armature space: faces -Y"}

# ---- angry, after a wrong not-out (the user's list, 22 December 2026): from the end of the appeal, hands on his
# head, gloves flung out at the umpire, then hands on hips, glaring
import ucb.react as R
importlib.reload(R)
act_angry = K.bake_clip(rig, "angry", R.fuming(rig, b, meshes, make_keeper_appeal()(K_END), V(0.0, -24.0, 1.7)), R.F_END)
acts.append(act_angry)
meta["clips"]["angry"] = {"duration": R.F_END, "from": "appeal"}
for m in meshes:
    m.hide_viewport = False
rig.animation_data.action = acts[0]
if EXPORT:
    EX.export_glb(rig, meshes, os.path.join(C.PUBLIC, "players", "keeper.glb"), animations=True)
    with open(os.path.join(C.PUBLIC, "players", "keeper.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "keeper_anim.blend"))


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
    react_sheet(act_angry, (0.0, 0.34, 0.8, 1.2, 1.5, 1.9, 2.45, 2.95), "keeper_angry",
                (1.5, -4.3, 1.45), (4.5, -0.4, 1.3), (0.0, 0.0, 1.05))
