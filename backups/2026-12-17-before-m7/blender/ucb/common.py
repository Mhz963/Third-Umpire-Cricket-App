"""Shared helpers for the Umpire's Call Blender pipeline (Blender 4.5 + MPFB 2.0.18)."""
import bpy, bmesh, os, re, math
from mathutils import Vector, Matrix

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ART = os.path.join(REPO, "art")
TEX_OUT = os.path.join(ART, "tex")
# Raw exports (2k PNG textures, float geometry). tools/assets/pack.mjs compresses them into
# apps/preview/public/assets (KTX2 textures, meshopt geometry and animation), which is what the app loads.
PUBLIC = os.path.join(ART, "export")
os.makedirs(TEX_OUT, exist_ok=True)

from bl_ext.user_default.mpfb.services.locationservice import LocationService  # noqa: E402

MH_DATA = LocationService.get_user_data()


def mh(rel):
    """Absolute path inside the MPFB user data dir."""
    return os.path.join(MH_DATA, rel)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # read_factory_settings disables extensions in this session; re-enable MPFB
    try:
        bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")
    except Exception as e:  # already enabled
        print("addon_enable:", e)


def clear_objects():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures, bpy.data.curves):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def parse_mhmat(path):
    """Return dict of key -> value string (first token rest) for an MHMAT file, with texture paths made absolute."""
    out = {}
    base = os.path.dirname(path)
    for line in open(path, encoding="utf-8", errors="ignore"):
        line = line.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        k, v = parts
        if k.endswith("Texture") or k == "texture":
            v = os.path.normpath(os.path.join(base, v))
        out[k] = v
    return out


def mhclo_material_path(mhclo_path):
    for line in open(mhclo_path, encoding="utf-8", errors="ignore"):
        if line.startswith("material "):
            return os.path.normpath(os.path.join(os.path.dirname(mhclo_path), line.split(None, 1)[1].strip()))
    return None


def set_active(obj):
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def apply_modifier(obj, name):
    set_active(obj)
    bpy.ops.object.modifier_apply(modifier=name)


def tri_count(obj):
    if obj.type != "MESH":
        return 0
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def bone_world(rig, name, which="head"):
    b = rig.data.bones[name]
    v = b.head_local if which == "head" else b.tail_local
    return rig.matrix_world @ v


def new_mesh_object(name, bm, parent=None, collection=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def smooth_shade(obj, angle_deg=None):
    for p in obj.data.polygons:
        p.use_smooth = True
    if angle_deg is not None:
        set_active(obj)
        try:
            bpy.ops.object.shade_auto_smooth(angle=math.radians(angle_deg))
        except Exception:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle_deg))


def weight_to_bones(obj, rig, weights_fn):
    """weights_fn(world_co) -> dict bone_name -> weight. Adds vertex groups + armature modifier."""
    groups = {}
    mw = obj.matrix_world
    for v in obj.data.vertices:
        w = weights_fn(mw @ v.co)
        tot = sum(w.values()) or 1.0
        for bn, wt in w.items():
            if wt <= 0:
                continue
            g = groups.get(bn)
            if g is None:
                g = obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)
                groups[bn] = g
            g.add([v.index], wt / tot, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    obj.parent = rig
    return obj
