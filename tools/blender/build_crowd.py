"""Render crowd impostor sprites: varied MakeHuman spectators (CC0 system assets; polo CC0; Mindfront trousers
CC BY 4.0), each posed seated / clapping / cheering, front orthographic view on a transparent background.
A second render per frame is a shirt mask (team-colour tinting at runtime). tools/textures/crowd_atlas.py packs
the frames into the atlas.
blender -b --python tools/blender/build_crowd.py -- [--people N] [--samples S] [--start K]"""
import sys, os, math, random, importlib, time, json
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector, Quaternion
import ucb.common as C
import ucb.human as H
import ucb.materials as MAT
import ucb.pose as PO
for m in (C, H, MAT, PO):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default


PEOPLE = arg("--people", 24)
SAMPLES = arg("--samples", 24)
START = arg("--start", 0)
OUT = r"D:\Tools\tmp\crowd"
os.makedirs(OUT, exist_ok=True)
W, H_PX = 160, 320          # rendered size; the atlas downsamples to 64 x 128
FRAME_H = 2.0               # metres covered by the frame height (frame bottom = floor the feet rest on)

H.CLOTHES.update({
    "casual_m1": "clothes/male_casualsuit01/male_casualsuit01.mhclo",
    "casual_m2": "clothes/male_casualsuit02/male_casualsuit02.mhclo",
    "casual_m3": "clothes/male_casualsuit03/male_casualsuit03.mhclo",
    "casual_m5": "clothes/male_casualsuit05/male_casualsuit05.mhclo",
    "casual_m6": "clothes/male_casualsuit06/male_casualsuit06.mhclo",
    "work_m": "clothes/male_worksuit01/male_worksuit01.mhclo",
    "casual_f1": "clothes/female_casualsuit01/female_casualsuit01.mhclo",
    "casual_f2": "clothes/female_casualsuit02/female_casualsuit02.mhclo",
    "sport_f": "clothes/female_sportsuit01/female_sportsuit01.mhclo",
})
for k in range(1, 7):
    H.CLOTHES[f"shoes{k}"] = f"clothes/shoes0{k}/shoes0{k}.mhclo"
HAIR_M = ["short01", "short02", "short03", "short04", "afro01", None]
HAIR_F = ["bob01", "bob02", "long01", "ponytail01", "braid01", "afro01"]
TROUSER_TINTS = [(0.10, 0.12, 0.18), (0.16, 0.16, 0.17), (0.30, 0.27, 0.20), (0.18, 0.25, 0.42), (0.08, 0.08, 0.09)]


def person_spec(i):
    rnd = random.Random(1000 + i)
    female = rnd.random() < 0.34
    age = rnd.choice(["young", "young", "middleage", "middleage", "old"])
    race = rnd.choice(["african", "asian", "asian", "caucasian", "caucasian"])
    macro = {"gender": 0.0 if female else 1.0,
             "age": {"young": rnd.uniform(0.25, 0.45), "middleage": rnd.uniform(0.5, 0.7), "old": rnd.uniform(0.75, 0.95)}[age],
             "muscle": rnd.uniform(0.35, 0.65), "weight": rnd.uniform(0.3, 0.85), "height": rnd.uniform(0.35, 0.65),
             "proportions": 0.5}
    races = {"african": 0.0, "asian": 0.0, "caucasian": 0.0}
    races[race] = 0.8
    for k in races:
        races[k] += 0.1
    polo = rnd.random() < 0.62
    if polo:
        clothes = ["polo", "trousers_mf"]
    else:
        clothes = [rnd.choice(["casual_f1", "casual_f2", "sport_f"] if female else
                              ["casual_m1", "casual_m2", "casual_m3", "casual_m5", "casual_m6", "work_m"])]
    # these two outfits carry a printed logo: swap for plain ones
    clothes = [{"casual_m2": "casual_m6", "casual_f2": "casual_f1"}.get(c, c) for c in clothes]
    clothes.append(f"shoes{rnd.choice([1, 2, 3, 5, 6])}")
    hair = rnd.choice(HAIR_F if female else HAIR_M)
    sex = "female" if female else "male"
    return {
        "id": i, "female": female, "polo": polo, "seed": 1000 + i,
        "macro": macro, "race": races,
        "skin": f"skins/{age}_{race}_{sex}/{age}_{race}_{sex}.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow001/eyebrow001.mhclo",
        "hair": f"hair/{hair}/{hair}.mhclo" if hair else None,
        "clothes": clothes,
        "trouser_tint": TROUSER_TINTS[rnd.randrange(len(TROUSER_TINTS))],
        "head": (rnd.uniform(-12, 12), rnd.uniform(-6, 8)),
    }


def materials(h, spec):
    skin = C.parse_mhmat(h["skin_mhmat"])
    MAT.assign(h["body"], MAT.pbr("skin", base=skin.get("diffuseTexture"), roughness=0.6))
    for kind, o in h["parts"].items():
        mm = C.parse_mhmat(C.mhclo_material_path(o["mhclo"]))
        alpha = kind in ("eyebrows", "hair")
        m = MAT.pbr(kind, base=mm.get("diffuseTexture"), roughness=0.7, alpha_from_base=alpha, double_sided=alpha)
        MAT.assign(o, m)
    for key, o in h["clothes"].items():
        if key == "polo":
            m = MAT.pbr("shirt", color=(0.78, 0.78, 0.78, 1), roughness=0.8)
        else:
            mm = C.parse_mhmat(C.mhclo_material_path(o["mhclo"]))
            tint = (*spec["trouser_tint"], 1) if key == "trousers_mf" else (1, 1, 1, 1)
            m = MAT.pbr(key, base=mm.get("diffuseTexture"), color=tint, roughness=0.8)
            if key == "trousers_mf":  # multiply the texture by the tint
                nt = m.node_tree
                bsdf = nt.nodes["Principled BSDF"]
                tex = [n for n in nt.nodes if n.type == "TEX_IMAGE"][0]
                mul = nt.nodes.new("ShaderNodeMix")
                mul.data_type = "RGBA"
                mul.blend_type = "MULTIPLY"
                mul.inputs["Factor"].default_value = 1.0
                nt.links.new(tex.outputs["Color"], mul.inputs["A"])
                mul.inputs["B"].default_value = tint
                nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
        MAT.assign(o, m)


def pose(rig, frame, spec):
    PO._reset_pose(rig)
    P = lambda n: rig.pose.bones[n]
    hip = (P("thigh_l").head.z + P("thigh_r").head.z) / 2
    PO.translate_world(rig, "pelvis", Vector((0, 0.05, 0.50 - hip)))
    for s, sx in (("l", 1), ("r", -1)):
        PO.aim(rig, f"thigh_{s}", Vector((0.10 * sx, -1.0, 0.04)))
        PO.aim(rig, f"calf_{s}", Vector((0.03 * sx, -0.12, -1.0)))
        PO._set_foot(rig, s, P(f"calf_{s}").tail.copy())
    lean = {"sit": -6, "clap": 6, "cheer": -2}[frame]
    for b in ("spine_01", "spine_02", "spine_03"):
        PO.rotate_world(rig, b, Quaternion(Vector((1, 0, 0)), math.radians(lean / 3)))
    yaw, pitch = spec["head"]
    PO.rotate_world(rig, "head", Quaternion(Vector((0, 0, 1)), math.radians(yaw)) @ Quaternion(Vector((1, 0, 0)), math.radians(-pitch)))
    chest = P("spine_03").tail.copy()
    for s, sx in (("l", 1), ("r", -1)):
        sh = P(f"upperarm_{s}").head.copy()
        if frame == "sit":
            knee = P(f"calf_{s}").head.copy()
            hipj = P(f"thigh_{s}").head.copy()
            tgt = hipj.lerp(knee, 0.62) + Vector((-0.03 * sx, 0, 0.09))
            pole = Vector((0.5 * sx, 0.8, -0.3))
        elif frame == "clap":
            tgt = Vector((0.015 * sx, chest.y - 0.32, chest.z - 0.12))
            pole = Vector((0.7 * sx, 0.2, -0.7))
        else:
            tgt = Vector((sh.x + 0.22 * sx, sh.y - 0.12, sh.z + 0.52))
            pole = Vector((1.0 * sx, 0.3, -0.2))
        PO.two_bone_ik(rig, f"upperarm_{s}", f"lowerarm_{s}", tgt, pole)


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = W, H_PX
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.55, 0.6, 0.68, 1)
    bg.inputs["Strength"].default_value = 0.9
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = FRAME_H
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    cam.location = (0, -6.0, FRAME_H / 2)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    sun_d = bpy.data.lights.new("sun", "SUN")
    sun_d.energy = 3.2
    sun_d.angle = math.radians(8)
    sun = bpy.data.objects.new("sun", sun_d)
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(38), math.radians(-18), math.radians(-12))
    return sc


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


C.reset_scene()
sc = setup_render()
meta = []
t0 = time.time()
for i in range(START, START + PEOPLE):
    t = time.time()
    spec = person_spec(i)
    h = H.build_human(spec)
    rig, body = h["rig"], h["body"]
    H.bake_body(body)
    materials(h, spec)
    objs = [body] + list(h["parts"].values()) + list(h["clothes"].values())
    shirt = h["clothes"].get("polo")
    shirt_bsdf = shirt.material_slots[0].material.node_tree.nodes["Principled BSDF"] if shirt else None
    for frame in ("sit", "clap", "cheer"):
        pose(rig, frame, spec)
        if shirt_bsdf:
            shirt_bsdf.inputs["Base Color"].default_value = (0.78, 0.78, 0.78, 1)
        render(os.path.join(OUT, f"p{i:02d}_{frame}.png"))
        if shirt_bsdf:  # same frame with a near-black shirt: the difference is the shirt mask
            shirt_bsdf.inputs["Base Color"].default_value = (0.03, 0.03, 0.03, 1)
            render(os.path.join(OUT, f"p{i:02d}_{frame}_dark.png"))
    meta.append({k: spec[k] for k in ("id", "female", "polo", "skin", "hair", "clothes")})
    # remove this person before the next one
    for o in [rig] + objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)
    print(f"CROWD person {i}: {'polo' if shirt else spec['clothes'][0]} {spec['skin'].split('/')[1]} "
          f"{(spec['hair'] or 'bald').split('/')[1] if spec['hair'] else 'bald'} {time.time() - t:.1f}s", flush=True)

with open(os.path.join(OUT, f"meta_{START}.json"), "w") as f:
    json.dump(meta, f, indent=1)
print(f"CROWD done {PEOPLE} people in {time.time() - t0:.0f}s")
