"""Build the stadium stand module GLB with a baked AO lightmap.
blender -b --python tools/blender/build_stadium.py -- [--samples N] [--size PX] [--no-bake]"""
import sys, os, json, math, importlib, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
import ucb.common as C
import ucb.materials as MAT
import ucb.export as EX
import ucb.stands as SD
for m in (C, MAT, EX, SD):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default


SAMPLES = arg("--samples", 96)
SIZE = arg("--size", 1024)
NO_BAKE = "--no-bake" in argv
OUT_DIR = os.path.join(C.PUBLIC, "stadium")
os.makedirs(OUT_DIR, exist_ok=True)

C.reset_scene()
T = lambda n: os.path.join(C.TEX_OUT, n)
MAT.pbr("concrete", base=T("concrete_a.jpg"), roughness=0.9)
MAT.pbr("aisle", base=T("aisle_a.jpg"), roughness=0.85)
MAT.pbr("roof", base=T("roof_a.jpg"), roughness=0.6, metallic=0.0)
MAT.pbr("fascia", color=(0.80, 0.81, 0.83, 1), roughness=0.5)
MAT.pbr("dark", color=(0.05, 0.055, 0.06, 1), roughness=0.7)
MAT.pbr("steel", color=(0.6, 0.62, 0.64, 1), roughness=0.5, metallic=0.4)
MAT.pbr("seatbacks", base=T("seatback_a.png"), roughness=0.45, alpha_from_base=True, double_sided=True)
bpy.data.materials["seatbacks"].name = "seatbacks.mask"

t0 = time.time()
shell, seats, outer, data = SD.build_module()
for o in (shell, seats, outer):
    print(f"TRIS {o.name} {C.tri_count(o)}")


def gltf_settings_group():
    """Node group the glTF exporter reads for the occlusion texture (exported with its own texCoord)."""
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng:
        return ng
    ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def bake_shell_ao(ob, others, path):
    img = bpy.data.images.new("stand_ao", SIZE, SIZE, alpha=False)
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
    print(f"AO bake {SIZE}px x {SAMPLES} spp: {time.time() - t:.0f}s")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    # keep the image for export as the glTF occlusion texture (texCoord 1 = "lm")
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


if not NO_BAKE:
    # neighbours (rotated copies) and the ground make the bake see the whole bowl around this module
    helpers = []
    for k in (-2, -1, 1, 2):
        for src in (shell, seats, outer):
            d = src.copy()
            d.rotation_euler.z = k * SD.DELTA
            bpy.context.scene.collection.objects.link(d)
            helpers.append(d)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=140, segments=64)
    ground = C.new_mesh_object("bake_ground", bm)
    helpers.append(ground)
    img = bake_shell_ao(shell, helpers, os.path.join(C.TEX_OUT, "stand_ao.png"))
    seat_ao_from_lightmap(seats, shell, img)
    for h in helpers:
        bpy.data.objects.remove(h, do_unlink=True)

EX.export_objects([shell, seats, outer], os.path.join(OUT_DIR, "stand_module.glb"))
data["build_s"] = round(time.time() - t0, 1)
with open(os.path.join(OUT_DIR, "stands.json"), "w") as f:
    json.dump(data, f, indent=1)
print("wrote", os.path.join(OUT_DIR, "stands.json"), len(data["rows"]), "rows")
