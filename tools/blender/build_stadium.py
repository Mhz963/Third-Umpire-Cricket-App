"""Build a ground's stands and buildings with baked AO lightmaps (see ucb/venues.py for the grounds).
blender -b --python tools/blender/build_stadium.py -- [--venue home|mcg|lords|sharjah] [--samples N] [--size PX] [--no-bake]
Writes art/export/stadium/<venue>/stands.glb (every stand type once, every special building once) and stands.json
(the slots round the ground, the seat rows for the crowd, sight screens, floodlights, screens, roof shadow)."""
import sys, os, json, math, importlib, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
import ucb.common as C
import ucb.materials as MAT
import ucb.export as EX
import ucb.stands as SD
import ucb.venues as V
for m in (C, MAT, EX, SD, V):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default


VENUE = arg("--venue", "home")
SAMPLES = arg("--samples", 96)
SIZE = arg("--size", 1024)
NO_BAKE = "--no-bake" in argv
cfg = V.VENUES[VENUE]
OUT_DIR = os.path.join(C.PUBLIC, "stadium", VENUE)
os.makedirs(OUT_DIR, exist_ok=True)

C.reset_scene()
T = lambda n: os.path.join(C.TEX_OUT, n)
MAT.pbr("seatbacks", base=T("seatback_a.png"), roughness=0.45, alpha_from_base=True, double_sided=True)
bpy.data.materials["seatbacks"].name = "seatbacks.mask"
WHITE = (0.90, 0.91, 0.92, 1)


def stand_mats(tag):
    MAT.pbr(f"concrete@{tag}", base=T(cfg["materials"]["concrete"]), roughness=0.9)
    MAT.pbr(f"aisle@{tag}", base=T("aisle_a.jpg"), roughness=0.85)
    MAT.pbr(f"roof@{tag}", base=T("roof_a.jpg"), roughness=0.6, metallic=0.0)
    MAT.pbr(f"fascia@{tag}", color=(0.80, 0.81, 0.83, 1), roughness=0.5)
    MAT.pbr(f"dark@{tag}", color=(0.05, 0.055, 0.06, 1), roughness=0.7)
    MAT.pbr(f"steel@{tag}", color=(0.6, 0.62, 0.64, 1), roughness=0.5, metallic=0.4)
    MAT.pbr(f"glass@{tag}", color=(0.07, 0.09, 0.11, 1), roughness=0.08, metallic=0.2)
    MAT.pbr(f"canopy@{tag}", base=T("fabric_a.jpg"), roughness=0.75, double_sided=True)


def piece_mats(name):
    if name == "pavilion":
        MAT.pbr(f"concrete@{name}", base=T("concrete_a.jpg"), roughness=0.9)
        MAT.pbr(f"brick@{name}", base=T("brick_a.jpg"), roughness=0.85)
        MAT.pbr(f"bay@{name}", base=T("pavilion_bay.jpg"), roughness=0.8)
        MAT.pbr(f"stone@{name}", color=(0.74, 0.66, 0.51, 1), roughness=0.8)
        MAT.pbr(f"slate@{name}", color=(0.13, 0.14, 0.16, 1), roughness=0.6)
        MAT.pbr(f"white@{name}", color=WHITE, roughness=0.5)
        MAT.pbr(f"glass@{name}", color=(0.07, 0.09, 0.11, 1), roughness=0.08, metallic=0.2)
        MAT.pbr(f"dark@{name}", color=(0.05, 0.055, 0.06, 1), roughness=0.7)
    elif name == "media":
        MAT.pbr(f"white@{name}", color=(0.93, 0.94, 0.95, 1), roughness=0.32, metallic=0.15)
        MAT.pbr(f"glass@{name}", color=(0.05, 0.07, 0.09, 1), roughness=0.05, metallic=0.3)
        MAT.pbr(f"concrete@{name}", base=T("concrete_a.jpg"), roughness=0.9)
        MAT.pbr(f"dark@{name}", color=(0.05, 0.055, 0.06, 1), roughness=0.7)
    elif name == "shpav":
        MAT.pbr(f"concrete@{name}", base=T("concrete_sand.jpg"), roughness=0.85)
        MAT.pbr(f"glass@{name}", color=(0.08, 0.12, 0.15, 1), roughness=0.06, metallic=0.3)
        MAT.pbr(f"white@{name}", color=WHITE, roughness=0.5)
        MAT.pbr(f"dark@{name}", color=(0.05, 0.055, 0.06, 1), roughness=0.7)
        MAT.pbr(f"steel@{name}", color=(0.6, 0.62, 0.64, 1), roughness=0.5, metallic=0.4)
    else:
        raise ValueError(name)


def lightmap_uv(ob):
    """A second UV map "lm" unwrapped for the AO bake (uniform texel density)."""
    me = ob.data
    if "lm" not in me.uv_layers:
        me.uv_layers.new(name="lm")
    me.uv_layers.active = me.uv_layers["lm"]
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006, area_weight=0.0, correct_aspect=True,
                             scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    me.uv_layers.active = me.uv_layers["UVMap"]
    me.uv_layers["UVMap"].active_render = True


t0 = time.time()
stands = {}
for tag, spec in cfg["stands"].items():
    stand_mats(tag)
    stands[tag] = SD.build_stand(spec, tag)
pieces = {}
for pc in cfg["pieces"]:
    piece_mats(pc["name"])
    obs, pdata = V.PIECES[pc["name"]](pc["name"])
    lightmap_uv(obs[0])
    pieces[pc["name"]] = (obs, pdata, pc["angle"] * V.DEG)
canon = [o for s in stands.values() for o in s[:3] if o is not None] + [o for p in pieces.values() for o in p[0]]
tris = 0
for o in canon:
    n = C.tri_count(o)
    tris += n
    print(f"TRIS {o.name:22s} {n}")
uses = {tag: cfg["slots"].count(tag) for tag in stands}
print("TRIS per ground (instanced)", sum(C.tri_count(o) * uses.get(o.name.split("__")[1], 1) for o in canon))


def gltf_settings_group():
    """Node group the glTF exporter reads for the occlusion texture (exported with its own texCoord)."""
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng:
        return ng
    ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def bake_ao(ob, name):
    img = bpy.data.images.new(f"ao_{VENUE}_{name}", SIZE, SIZE, alpha=False)
    img.generated_color = (1, 1, 1, 1)
    nodes = []
    for mat in ob.data.materials:
        nt = mat.node_tree
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "lm"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.nodes.active = tex
        nodes.append((mat, uv, tex))
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = SAMPLES
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    sc.world.light_settings.distance = 10.0
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    t = time.time()
    ob.data.uv_layers.active = ob.data.uv_layers["lm"]  # Cycles bakes into the active UV map
    bpy.ops.object.bake(type="AO", margin=6, use_clear=True)
    ob.data.uv_layers.active = ob.data.uv_layers["UVMap"]
    ob.data.uv_layers["UVMap"].active_render = True
    print(f"AO bake {name} {SIZE}px x {SAMPLES} spp: {time.time() - t:.0f}s")
    img.filepath_raw = T(f"ao_{VENUE}_{name}.png")
    img.file_format = "PNG"
    img.save()
    ng = gltf_settings_group()
    for mat, uv, tex in nodes:
        nt = mat.node_tree
        g = nt.nodes.new("ShaderNodeGroup")
        g.node_tree = ng
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    return img


def seat_ao_from_lightmap(seats, shell, img):
    """Seat-back strips take the AO of the tread they stand on (sampled from the shell's baked lightmap)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from mathutils.interpolate import poly_3d_calc
    import numpy as np
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(shell, dg)
    W, H = img.size
    px = np.array(img.pixels[:], np.float32).reshape(H, W, 4)[..., 0]
    me, sm = seats.data, shell.data
    lm = sm.uv_layers["lm"].data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new("AO", "BYTE_COLOR", "POINT")
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
    vals = []
    zs = {}
    for v in me.vertices:
        zs.setdefault((round(v.co.x, 3), round(v.co.y, 3)), []).append(v.co.z)
    for v in me.vertices:
        z_bot = min(z for z in zs[(round(v.co.x, 3), round(v.co.y, 3))] if z > v.co.z - 0.6)
        top = v.co.z - z_bot > 0.25
        hit = bvh.ray_cast(Vector((v.co.x, v.co.y, z_bot + 0.02)), Vector((0, 0, -1)), 0.2)
        ao = 1.0
        if hit[0] is not None:
            poly = sm.polygons[hit[2]]
            co = [sm.vertices[i].co for i in poly.vertices]
            w = poly_3d_calc(co, hit[0])
            uv = sum((lm[li].uv * wi for li, wi in zip(poly.loop_indices, w)), Vector((0, 0)))
            x = min(W - 1, max(0, int(uv.x * W)))
            y = min(H - 1, max(0, int(uv.y * H)))
            ao = float(px[y, x])
        ao = min(1.0, ao * 1.1 + 0.04) if top else ao * 0.78
        ca.data[v.index].color = (ao, ao, ao, 1.0)
        vals.append(ao)
    print(f"seat AO from lightmap: mean {sum(vals) / len(vals):.2f} min {min(vals):.2f} max {max(vals):.2f}")


def helpers_around(target_angle, skip_slot=None, skip_piece=None):
    """Copies of everything round the ground, turned so the target sits at angle 0 (its neighbours occlude it)."""
    out = []
    for k, tag in enumerate(cfg["slots"]):
        if tag is None or k == skip_slot:
            continue
        for src in stands[tag][:3]:
            if src is None:
                continue
            d = src.copy()
            d.rotation_euler.z = k * SD.DELTA - target_angle
            bpy.context.scene.collection.objects.link(d)
            d.hide_render = False
            out.append(d)
    for name, (obs, _pd, ang) in pieces.items():
        if name == skip_piece:
            continue
        for src in obs:
            d = src.copy()
            d.rotation_euler.z = ang - target_angle
            bpy.context.scene.collection.objects.link(d)
            d.hide_render = False
            out.append(d)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=190, segments=64)
    g = C.new_mesh_object("bake_ground", bm)
    out.append(g)
    return out


if not NO_BAKE:
    for tag, (shell, seats, outer, _d) in stands.items():
        k0 = cfg["slots"].index(tag)
        for o in canon:
            o.hide_render = True
        for o in (shell, seats, outer):
            if o is not None:
                o.hide_render = False
        hs = helpers_around(k0 * SD.DELTA, skip_slot=k0)
        img = bake_ao(shell, tag)
        if seats is not None:
            seat_ao_from_lightmap(seats, shell, img)
        for h in hs:
            bpy.data.objects.remove(h, do_unlink=True)
    for name, (obs, _pd, ang) in pieces.items():
        for o in canon:
            o.hide_render = True
        for o in obs:
            o.hide_render = False
        hs = helpers_around(ang, skip_piece=name)
        img = bake_ao(obs[0], name)
        if len(obs) > 1:
            seat_ao_from_lightmap(obs[1], obs[0], img)
        for h in hs:
            bpy.data.objects.remove(h, do_unlink=True)
    for o in canon:
        o.hide_render = False

EX.export_objects(canon, os.path.join(OUT_DIR, "stands.glb"))
data = {
    "id": VENUE, "name": cfg["name"], "modules": SD.N_MODULES, "delta": SD.DELTA, "seat_w": SD.SEAT_W,
    "aisle_half": SD.AISLE_HALF,
    "stands": {tag: s[3] for tag, s in stands.items()},
    "slots": cfg["slots"],
    "pieces": [{"name": n, "angle": ang, "lines": pd["lines"]} for n, (_o, pd, ang) in pieces.items()],
    "seat_colours": cfg["seat_colours"], "sight": cfg["sight"], "shadow": cfg["shadow"], "pylons": cfg["pylons"],
    "screens": cfg["screens"], "backdrop": cfg["backdrop"], "crowd": cfg["crowd"],
    "build_s": round(time.time() - t0, 1),
}
with open(os.path.join(OUT_DIR, "stands.json"), "w") as f:
    json.dump(data, f, indent=1)
print("wrote", os.path.join(OUT_DIR, "stands.json"), {t: len(s[3]["rows"]) for t, s in stands.items()}, "rows",
      f"in {time.time() - t0:.0f}s")
