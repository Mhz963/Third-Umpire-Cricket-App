"""Umpire clips (armature space: the umpire faces -Y, his left is +X, the batter is about 20 m away at -Y).

'stance'  bowler's-end stance as the bowler runs in: knees soft, leaning in, hands clasped at the belt (3 s loop)
'idle'    square-leg umpire: upright, hands clasped behind the back, weight shifting foot to foot (4 s loop)
'out'     from the stance: straightens and raises the right index finger, holds it, lowers it (2.6 s)
'wide'    from the stance: both arms straight out to the sides, held, lowered (2.6 s)

blender -b --python tools/blender/anim_umpire.py -- [--no-export]"""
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
rig, meshes, b = K.open_role(ROOT, "umpire")
V, lerp, ease = K.V, K.lerp, K.ease
TAU = 2 * math.pi
BATTER = V(0.0, -20.0, 0.95)


def feet(width=0.17, yaw=9.0):
    return {"foot_l": V(width, 0.0, b.ANK), "foot_r": V(-width, 0.0, b.ANK), "foot_l_yaw": yaw, "foot_r_yaw": -yaw}


def clasp_front(lean):
    """Hands clasped in front of the belt, left over right; lean 0 = upright .. 1 = the bowler's-end stance."""
    y = -0.215 - 0.05 * lean
    z = 0.925 - 0.035 * lean
    return {
        "hand_l": V(0.07, y - 0.012, z), "hand_l_F": (-0.78, -0.15, -0.6), "hand_l_D": (0.0, -1.0, 0.15),
        "hand_r": V(-0.07, y + 0.006, z - 0.01), "hand_r_F": (0.78, -0.15, -0.6), "hand_r_D": (0.0, -1.0, 0.15),
        "elbow_l": V(1.0, 0.6, -0.4), "elbow_r": V(-1.0, 0.6, -0.4),
        "fingers_l": 0.45, "fingers_r": 0.45, "thumb_l": (0.25, 0.3, 0.2), "thumb_r": (0.25, 0.3, 0.2),
    }


def body(lean, t=0.0, breathe=1.0):
    br = math.sin(TAU * t / 3.0) * breathe
    c = {
        "pelvis": V(0.0, 0.035 * lean, b.pel.z - 0.055 * lean + 0.002 * br),
        "pelvis_rot": (0.0, 11.0 * lean, 0.0),
        "spine_rot": (0.0, 13.0 * lean + 0.8 * br, 0.0),
        "look": BATTER,
    }
    c.update(feet())
    return c


def stance(t):
    c = body(1.0, t)
    c.update(clasp_front(1.0))
    return c


def idle(t):
    w = math.sin(TAU * t / 4.0)                      # weight shift, one cycle per loop
    c = {
        "pelvis": V(0.018 * w, 0.004, b.pel.z - 0.012 - 0.004 * abs(w)),
        "pelvis_rot": (2.0 * w, 1.5, -2.2 * w),
        "spine_rot": (-1.5 * w, -1.0, 2.6 * w),
        "look": V(1.5 * math.sin(TAU * t / 4.0 + 0.8), -15.0, 0.9),
        "hand_l": V(0.065, 0.205, 0.95), "hand_l_F": (-0.8, 0.1, -0.55), "hand_l_D": (0.0, 1.0, 0.1),
        "hand_r": V(-0.065, 0.195, 0.94), "hand_r_F": (0.8, 0.1, -0.55), "hand_r_D": (0.0, 1.0, 0.1),
        "elbow_l": V(1.0, 0.5, -0.5), "elbow_r": V(-1.0, 0.5, -0.5),
        "fingers_l": 0.5, "fingers_r": 0.5, "thumb_l": (0.3, 0.35, 0.25), "thumb_r": (0.3, 0.35, 0.25),
    }
    c.update(feet(0.165, 11.0))
    return c


def side(s):
    g = b.sgn[s]
    return {f"hand_{s}": b.side_hand(s, drop=0.0, fwd=0.03), f"hand_{s}_F": (0.08 * g, -0.12, -1.0),
            f"hand_{s}_D": (g, 0.1, 0.0), f"elbow_{s}": V(0.3 * g, 1.0, 0.0), f"fingers_{s}": 0.35,
            f"thumb_{s}": (0.25, 0.3, 0.2)}


def mix(a, b2, k):
    """Blend two control dicts (keys of a; vectors lerped, tuples component-wise, numbers linearly)."""
    out = {}
    for key, va in a.items():
        vb = b2.get(key, va)
        if isinstance(va, Vector) or isinstance(vb, Vector):
            out[key] = Vector(va).lerp(Vector(vb), k)
        elif isinstance(va, tuple):
            out[key] = tuple(x + (y - x) * k for x, y in zip(va, vb))
        else:
            out[key] = va + (vb - va) * k
    return out


T0, T_UP, T_DOWN, T_END = 0.25, 0.62, 2.0, 2.6


def out(t):
    k_up = ease(t, T0, T_UP)
    k_down = ease(t, T_DOWN, T_END - 0.08)
    lean = 1.0 - 0.85 * ease(t, T0, T_UP) + 0.85 * k_down
    c = body(lean, t)
    c.update(clasp_front(lean))
    # right arm: a quick firm raise past the shoulder to straight up, index finger pointing to the sky
    up = {"hand_r": V(-0.165, -0.12, b.sh["r"].z + b.arm * 0.94), "hand_r_F": (0.05, -0.18, 1.0),
          "hand_r_D": (0.0, 1.0, 0.18), "elbow_r": V(-1.0, 0.25, 0.0), "fingers_r": 1.3, "index_r": 0.04,
          "thumb_r": (0.55, 0.65, 0.55)}
    mid = {"hand_r": V(-0.3, -0.32, 1.24), "hand_r_F": (0.1, -0.6, 0.8), "hand_r_D": (-0.2, 0.75, 0.2),
           "elbow_r": V(-1.0, 0.2, -0.2), "fingers_r": 1.0, "index_r": 0.25, "thumb_r": (0.5, 0.6, 0.5)}
    a = clasp_front(lean)
    if t < T_DOWN:
        k = k_up
        r = mix(a, mid, min(1.0, k / 0.5)) if k < 0.5 else mix(mid, up, (k - 0.5) / 0.5)
    else:
        k = k_down
        r = mix(up, mid, min(1.0, k / 0.5)) if k < 0.5 else mix(mid, a, (k - 0.5) / 0.5)
    for key in ("hand_r", "hand_r_F", "hand_r_D", "elbow_r", "fingers_r", "thumb_r"):
        c[key] = r[key]
    c["index_r"] = r.get("index_r", c.get("fingers_r"))
    # left hand lets go of the clasp and hangs by the side while the finger is up
    kl = ease(t, T0, T0 + 0.3) * (1.0 - ease(t, T_DOWN, T_END - 0.08))
    sl = mix(a, side("l"), kl)
    for key in ("hand_l", "hand_l_F", "hand_l_D", "elbow_l", "fingers_l"):
        c[key] = sl[key]
    return c


def wide(t):
    k_out = ease(t, T0, T_UP)
    k_back = ease(t, T_DOWN, T_END - 0.08)
    k = k_out * (1.0 - k_back)
    lean = 1.0 - 0.85 * k
    c = body(lean, t)
    a = clasp_front(lean)
    for s in "lr":
        g = b.sgn[s]
        sh = b.sh[s]
        o = {f"hand_{s}": V(sh.x + g * b.arm * 0.95, sh.y - 0.05, sh.z - 0.02), f"hand_{s}_F": (g, -0.05, 0.0),
             f"hand_{s}_D": (0.0, 0.0, 1.0), f"elbow_{s}": V(0.0, 1.0, -0.4), f"fingers_{s}": 0.12,
             f"thumb_{s}": (0.1, 0.15, 0.1)}
        # the arms swing out round the front, not through the body
        m = {f"hand_{s}": V(sh.x + g * 0.25, sh.y - 0.32, sh.z - 0.25), f"hand_{s}_F": (0.7 * g, -0.6, 0.0),
             f"hand_{s}_D": (0.0, 0.2, 1.0), f"elbow_{s}": V(0.6 * g, 0.8, -0.4), f"fingers_{s}": 0.25,
             f"thumb_{s}": (0.15, 0.2, 0.15)}
        r = mix(a, m, k / 0.5) if k < 0.5 else mix(m, o, (k - 0.5) / 0.5)
        for key in (f"hand_{s}", f"hand_{s}_F", f"hand_{s}_D", f"elbow_{s}", f"fingers_{s}", f"thumb_{s}"):
            c[key] = r[key]
    return c


acts = [
    K.bake_clip(rig, "stance", stance, 3.0, loop=True),
    K.bake_clip(rig, "idle", idle, 4.0, loop=True),
    K.bake_clip(rig, "out", out, T_END),
    K.bake_clip(rig, "wide", wide, T_END),
]
meta = {"fps": K.FPS, "clips": {"stance": {"loop": True}, "idle": {"loop": True},
                                "out": {"up": T_UP, "down": T_DOWN}, "wide": {"out": T_UP, "back": T_DOWN}},
        "frame": "armature space: faces -Y"}
for m in meshes:
    m.hide_viewport = False
rig.animation_data.action = acts[0]
if EXPORT:
    out_path = os.path.join(C.PUBLIC, "players", "umpire.glb")
    EX.export_glb(rig, meshes, out_path, animations=True)
    with open(os.path.join(C.PUBLIC, "players", "umpire.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "umpire_anim.blend"))
