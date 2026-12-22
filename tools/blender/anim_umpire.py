"""Umpire clips (armature space: the umpire faces -Y, his left is +X, the batter is about 20 m away at -Y).

'stance'    bowler's-end stance as the bowler runs in: knees soft, leaning in, hands clasped at the belt (3 s loop)
'idle'      square-leg umpire: upright, hands clasped behind the back, weight shifting foot to foot (4 s loop)
'out'       from the stance: straightens and raises the right arm straight up, the index finger dead straight and the
            other fingers in a fist, the thumb over them; holds it, lowers it (2.6 s)
'out_bent'  the same with Billy Bowden's crooked finger: the arm up and a little forward, the finger hooked (2.6 s)
'notout'    from the stance: comes up, hands still clasped, and shakes his head firmly: not out (1.9 s)
'wide'      from the stance: both arms straight out level with the shoulders, palms down, held, lowered (2.6 s)
'noball'    from the stance: the right arm straight out level with the shoulder, held, lowered (2.6 s)
(the signals as the user asked for them, 22 December 2026: "fully erect the finger, sometimes the bent finger"; the
head shake for not out; both arms for a wide; one arm for a no-ball, "like it happens in cricket")

blender -b --python tools/blender/anim_umpire.py -- [--no-export] [--sheet DIR [--only out,out_bent]]
  --sheet DIR   render stills of the signals into DIR (the game's close-up angle, and the raised hand in close)"""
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
SHEET = argv[argv.index("--sheet") + 1] if "--sheet" in argv else None
ONLY = argv[argv.index("--only") + 1].split(",") if "--only" in argv else None   # (with --sheet: just these clips)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
THUMBS = argv[argv.index("--thumbs") + 1] if "--thumbs" in argv else None   # (try thumb settings: stills, then quit)
rig, meshes, b = K.open_role(ROOT, "umpire")
V, lerp, ease = K.V, K.lerp, K.ease
TAU = 2 * math.pi
BATTER = V(0.0, -20.0, 0.95)

# the raised hand: a fist (first knuckle, the middle and end joints follow at 1.15 and 0.85), the thumb laid over the
# middle finger (clips.curl's thumbover: before it, the thumb stuck out like a pistol's hammer), and the index finger
# straight or, Bowden's, hooked at every joint
FIST = 1.45
FIST_THUMB = {"thumb_r": (0.0, 0.0, 0.0), "thumbover_r": "middle"}
CROOK = (0.12, 1.3, 0.75)   # Bowden's hook, each joint: nearly straight at the knuckle, sharp at the middle joint


def J(x):
    """A finger's three joints from the first one's curl (the others following at 1.15 and 0.85)."""
    return (x, x * 1.15, x * 0.85)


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
        "index_l": J(0.45), "index_r": J(0.45), "thumbover_l": "", "thumbover_r": "",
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
            f"thumb_{s}": (0.25, 0.3, 0.2), f"index_{s}": J(0.35), f"thumbover_{s}": ""}


def mix(a, b2, k):
    """Blend two control dicts (keys of a; vectors lerped, tuples component-wise, numbers linearly)."""
    out = {}
    for key, va in a.items():
        vb = b2.get(key, va)
        if isinstance(va, Vector) or isinstance(vb, Vector):
            out[key] = Vector(va).lerp(Vector(vb), k)
        elif isinstance(va, tuple):
            out[key] = tuple(x + (y - x) * k for x, y in zip(va, vb))
        elif isinstance(va, str):
            out[key] = vb if k >= 0.5 else va
        else:
            out[key] = va + (vb - va) * k
    return out


T0, T_UP, T_DOWN, T_END = 0.25, 0.62, 2.0, 2.6
ARM_KEYS = ("hand_{s}", "hand_{s}_F", "hand_{s}_D", "elbow_{s}", "fingers_{s}", "index_{s}", "thumb_{s}", "thumbover_{s}")


def keys(s):
    return [k.format(s=s) for k in ARM_KEYS]


def finger_up(bent):
    """The raised right hand. Straight: the arm straight up over the shoulder, the palm to the batter, the index finger
    straight up. Bent (Bowden's): the arm up and a little forward with the elbow soft, the finger hooked over."""
    sh = b.sh["r"]
    if not bent:
        return {"hand_r": V(sh.x + 0.035, sh.y - 0.07, sh.z + b.arm * 0.985), "hand_r_F": (0.03, -0.12, 1.0),
                "hand_r_D": (0.0, 1.0, 0.12), "elbow_r": V(-1.0, 0.3, 0.0), "fingers_r": FIST, "index_r": J(0.0),
                **FIST_THUMB}
    return {"hand_r": V(sh.x + 0.02, sh.y - 0.24, sh.z + b.arm * 0.9), "hand_r_F": (0.02, -0.5, 0.87),
            "hand_r_D": (0.0, 0.87, 0.5), "elbow_r": V(-1.0, 0.25, -0.3), "fingers_r": FIST, "index_r": CROOK,
            **FIST_THUMB}


def finger_mid(bent):
    """On the way up (and down): the hand by the shoulder, in front, the fist already made."""
    return {"hand_r": V(-0.3, -0.32, 1.24), "hand_r_F": (0.1, -0.6, 0.8), "hand_r_D": (-0.2, 0.75, 0.2),
            "elbow_r": V(-1.0, 0.2, -0.2), "fingers_r": FIST * 0.85,
            "index_r": tuple(x * 0.8 for x in CROOK) if bent else J(0.15),
            **FIST_THUMB}


def raise_finger(t, bent=False):
    k_up = ease(t, T0, T_UP)
    k_down = ease(t, T_DOWN, T_END - 0.08)
    lean = 1.0 - 0.85 * k_up + 0.85 * k_down
    c = body(lean, t)
    a = clasp_front(lean)
    c.update(a)
    up, mid = finger_up(bent), finger_mid(bent)
    if t < T_DOWN:
        r = mix(a, mid, min(1.0, k_up / 0.5)) if k_up < 0.5 else mix(mid, up, (k_up - 0.5) / 0.5)
    else:
        r = mix(up, mid, min(1.0, k_down / 0.5)) if k_down < 0.5 else mix(mid, a, (k_down - 0.5) / 0.5)
    for key in keys("r"):
        c[key] = r[key]
    # the left hand lets go of the clasp and hangs by the side while the finger is up
    kl = ease(t, T0, T0 + 0.3) * (1.0 - ease(t, T_DOWN, T_END - 0.08))
    sl = mix(a, side("l"), kl)
    for key in keys("l"):
        c[key] = sl[key]
    if bent:
        # Bowden leans into it: a little forward, the head cocked at the batter
        c["spine_rot"] = (c["spine_rot"][0] + 4.0 * k_up * (1 - k_down), c["spine_rot"][1] + 4.0 * k_up * (1 - k_down),
                          c["spine_rot"][2])
    return c


def out(t):
    return raise_finger(t, False)


def out_bent(t):
    return raise_finger(t, True)


def arms_out(t, sides):
    """One or both arms straight out to the side, level with the shoulder, palm down and the fingers together (the
    other hand, for one arm, lets go of the clasp and hangs by the side)."""
    k = ease(t, T0, T_UP) * (1.0 - ease(t, T_DOWN, T_END - 0.08))
    lean = 1.0 - 0.85 * k
    c = body(lean, t)
    a = clasp_front(lean)
    c.update(a)
    for s in "lr":
        g = b.sgn[s]
        sh = b.sh[s]
        if s in sides:
            o = {f"hand_{s}": V(sh.x + g * b.arm * 0.985, sh.y - 0.03, sh.z + 0.03), f"hand_{s}_F": (g, -0.03, 0.02),
                 f"hand_{s}_D": (0.0, 0.08, 1.0), f"elbow_{s}": V(0.0, 0.35, -1.0), f"fingers_{s}": 0.03,
                 f"index_{s}": J(0.02), f"thumb_{s}": (0.1, 0.06, 0.03), f"thumbover_{s}": ""}
            # the arms swing out round the front, not through the body
            m = {f"hand_{s}": V(sh.x + g * 0.25, sh.y - 0.32, sh.z - 0.25), f"hand_{s}_F": (0.7 * g, -0.6, 0.0),
                 f"hand_{s}_D": (0.0, 0.2, 1.0), f"elbow_{s}": V(0.6 * g, 0.8, -0.4), f"fingers_{s}": 0.2,
                 f"index_{s}": J(0.2), f"thumb_{s}": (0.15, 0.2, 0.15), f"thumbover_{s}": ""}
            r = mix(a, m, k / 0.5) if k < 0.5 else mix(m, o, (k - 0.5) / 0.5)
        else:
            r = mix(a, side(s), min(1.0, 2.0 * k))
        for key in keys(s):
            c[key] = r[key]
    return c


def wide(t):
    return arms_out(t, "lr")


def noball(t):
    return arms_out(t, "r")


N_SHAKE, N_STOP, N_END = 0.15, 1.35, 1.9


def notout(t):
    """From the stance: comes up, hands still clasped, and shakes his head firmly (three times, a good third of a turn
    each way, the shoulders going with it a little): not out."""
    lean = 1.0 - 0.6 * ease(t, 0.05, 0.35) + 0.6 * ease(t, N_END - 0.45, N_END - 0.05)
    c = body(lean, t)
    c.update(clasp_front(lean))
    env = ease(t, N_SHAKE - 0.05, N_SHAKE + 0.1) * (1.0 - ease(t, N_STOP - 0.15, N_STOP + 0.2))
    sway = math.sin(TAU * 2.4 * (t - N_SHAKE)) * env
    c["look"] = V(13.0 * sway, BATTER.y, 1.5)
    y, p, r = c["spine_rot"]
    c["spine_rot"] = (y + 4.0 * sway, p, r)
    return c


def try_thumbs(out_dir):
    """Stills of the raised fist with different thumbs (opp, curl triple), from the front, the game's side and inside."""
    os.makedirs(out_dir, exist_ok=True)
    for m in meshes:
        m.hide_viewport = False
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 16
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 300, 300
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes.get("Background").inputs[0].default_value = (0.55, 0.65, 0.8, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam")
    cd.sensor_fit = "VERTICAL"
    cd.angle_y = math.radians(15)
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    combos = [(0.0, (0.0, 0, 0)), (0.5, (0.0, 0, 0)), (0.0, (0.35, 0, 0))]   # (thumbopp, thumb) round the chosen first
    for i, (opp, th) in enumerate(combos):
        c = out(1.2)
        c["thumb_r"], c["thumbopp_r"], c["thumbover_r"] = th, opp, "middle"
        K.solve(rig, c)
        bpy.context.view_layer.update()
        h = rig.matrix_world @ rig.pose.bones["middle_01_r"].head
        for v, off in (("front", Vector((0.0, -0.7, 0.04))), ("three", Vector((0.45, -0.54, 0.0))),
                       ("inside", Vector((0.7, -0.05, 0.06)))):
            cam.location = h + off
            cam.rotation_euler = (-off).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(out_dir, f"thumb{i}_{v}.png")
            bpy.ops.render.render(write_still=True)
    print("THUMBS in", out_dir)


if THUMBS:
    try_thumbs(THUMBS)
    sys.exit(0)

SIGNALS = [("out", out, T_END), ("out_bent", out_bent, T_END), ("notout", notout, N_END),
           ("wide", wide, T_END), ("noball", noball, T_END)]
acts = []
if EXPORT or not SHEET:
    acts += [K.bake_clip(rig, "stance", stance, 3.0, loop=True), K.bake_clip(rig, "idle", idle, 4.0, loop=True)]
acts += [K.bake_clip(rig, name, fn, dur) for name, fn, dur in SIGNALS if not ONLY or name in ONLY]
meta = {"fps": K.FPS, "clips": {"stance": {"loop": True}, "idle": {"loop": True},
                                "out": {"up": T_UP, "down": T_DOWN}, "out_bent": {"up": T_UP, "down": T_DOWN},
                                "wide": {"out": T_UP, "back": T_DOWN}, "noball": {"out": T_UP, "back": T_DOWN},
                                "notout": {"shake": N_SHAKE, "stop": N_STOP, "duration": N_END}},
        "frame": "armature space: faces -Y"}
for m in meshes:
    m.hide_viewport = False
rig.animation_data.action = acts[0]


def sheet(out_dir):
    """Stills of each signal: the game's close-up (three-quarters on, from 15 m) and the raised hand in close."""
    os.makedirs(out_dir, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 16
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.render.resolution_x, sc.render.resolution_y = 360, 480
    sc.render.resolution_percentage = 100
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.55, 0.65, 0.8, 1)
    bg.inputs[1].default_value = 0.9
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    ang = math.radians(40)
    cd = bpy.data.cameras.new("cam")
    cd.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam

    def aim(loc, tgt, fov):
        cam.location = loc
        cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cd.angle_y = math.radians(fov)

    def view(v):
        if v == "game":
            return (math.sin(ang) * 15, -math.cos(ang) * 15, 1.95), (0.0, 0.0, 1.35), 11.5
        h = rig.matrix_world @ rig.pose.bones["middle_01_r"].head
        off = {"front": Vector((0.0, -0.75, 0.05)), "side": Vector((-0.75, -0.05, 0.05)),
               "three": Vector((0.48, -0.57, 0.0)), "back": Vector((0.0, 0.75, 0.05))}[v]
        return h + off, h, 17.0

    shots = [("out", 1.2, ("game", "front", "side", "three", "back")), ("out_bent", 1.2, ("game", "front", "side", "three")),
             ("wide", 1.2, ("game",)), ("noball", 1.2, ("game",)), ("notout", 0.25, ("game",)),
             ("notout", 0.36, ("game",)), ("notout", 0.46, ("game",))]
    by_name = {a.name: a for a in acts}
    for clip, t, views in shots:
        if clip not in by_name:
            continue
        rig.animation_data.action = by_name[clip]
        sc.frame_set(1 + int(round(t * K.FPS)))
        for v in views:
            aim(*view(v))
            sc.render.resolution_x, sc.render.resolution_y = (360, 480) if v == "game" else (360, 360)
            sc.render.filepath = os.path.join(out_dir, f"{clip}_{v}_{int(t * 100):03d}.png")
            bpy.ops.render.render(write_still=True)
    print("SHEET in", out_dir)


if SHEET:
    sheet(SHEET)
if EXPORT:
    rig.animation_data.action = acts[0]
    out_path = os.path.join(C.PUBLIC, "players", "umpire.glb")
    EX.export_glb(rig, meshes, out_path, animations=True)
    with open(os.path.join(C.PUBLIC, "players", "umpire.json"), "w") as f:
        json.dump(meta, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "umpire_anim.blend"))
