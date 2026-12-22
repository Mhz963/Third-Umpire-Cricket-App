"""Wicket-keeper clips, standing back to pace (armature space: the keeper faces -Y, towards the bowler).

'crouch'  low crouch on the balls of the feet as the bowler runs in, gloves together on the turf (2 s loop)
'keep'    from the crouch: rises with the delivery into a half-crouch, takes the ball at waist height in front of
          him (gloves together, fingers down), gives with it, and stands up (2.2 s; the take at T_TAKE)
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
TAKE = V(-0.04, -0.42, 0.86)          # where the gloves meet the ball (a touch to his right, waist high)


def keep(t):
    k_rise = ease(t, T_RISE, T_SET)
    k_up = ease(t, T_GIVE + 0.15, T_END - 0.1)
    c0 = crouch_ctrl(t, breathe=1.0 - k_rise)
    pel = c0["pelvis"].lerp(V(0.0, 0.07, 0.68), k_rise)
    pel = pel.lerp(V(0.0, 0.03, 0.82), k_up)
    # the weight goes onto the front of the feet as the ball arrives, then back as he takes it
    pel += V(0.0, -0.025, 0.0) * ease(t, T_SET, T_TAKE - 0.1) * (1.0 - ease(t, T_TAKE, T_GIVE))
    pitch = 30.0 + (16.0 - 30.0) * k_rise + (6.0 - 16.0) * k_up
    spine = 25.0 + (12.0 - 25.0) * k_rise + (4.0 - 12.0) * k_up
    c = {"pelvis": pel, "pelvis_rot": (0.0, pitch, 0.0), "spine_rot": (0.0, spine, 0.0)}
    heel = 32.0 + (6.0 - 32.0) * k_rise + (0.0 - 6.0) * k_up
    heel += 8.0 * ease(t, T_SET, T_TAKE - 0.1) * (1.0 - ease(t, T_TAKE, T_GIVE))
    for s in "lr":
        c.update(foot(s, heel))
    # gloves: from the turf up to a ready position, out to the ball, give back towards the body, then to the chest
    ready = V(0.0, -0.36, 0.67)
    give = TAKE + V(0.02, 0.20, 0.06)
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


acts = [K.bake_clip(rig, "crouch", crouch, 2.0, loop=True), K.bake_clip(rig, "keep", keep, T_END),
        K.bake_clip(rig, "stump", stump, S_END)]
meta = {"fps": K.FPS, "clips": {"crouch": {"loop": True},
                                "keep": {"rise": T_RISE, "take": T_TAKE, "take_point": [round(x, 3) for x in TAKE]},
                                "stump": {"take": S_TAKE, "take_point": [round(x, 3) for x in TAKE_S], "hit": S_HIT,
                                          "bails": [round(x, 3) for x in BAILS]}},
        "frame": "armature space: faces -Y"}
for m in meshes:
    m.hide_viewport = False
rig.animation_data.action = acts[0]
if EXPORT:
    EX.export_glb(rig, meshes, os.path.join(C.PUBLIC, "players", "keeper.glb"), animations=True)
    with open(os.path.join(C.PUBLIC, "players", "keeper.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "keeper_anim.blend"))
