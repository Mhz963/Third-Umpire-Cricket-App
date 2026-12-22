"""Triangle budget helpers: region-by-region decimation of the MakeHuman body.

The base mesh spends most of its triangles on the fingers and the face. A plain collapse decimation either
wrecks the face or leaves the hands dense, and a weighted one empties the low-weight region first. So each
region is decimated on its own, with every other vertex protected, to an exact share of its own triangles.
Vertex groups (skin weights) and UVs are interpolated by the modifier, so skinning and textures survive."""
import bpy
from .common import set_active

FINGER_KEYS = ("hand", "thumb", "index", "middle", "ring", "pinky")


def region_of(gi):
    def region(v):
        gs = [e for e in v.groups if e.group in gi]
        if not gs:
            return "other"
        g = gi[max(gs, key=lambda e: e.weight).group]
        if g == "head" or g.startswith("neck"):
            return "head"
        if any(k in g for k in FINGER_KEYS):
            return "hand"
        return "other"
    return region


def tris_by_region(obj):
    gi = {g.index: g.name for g in obj.vertex_groups}
    region = region_of(gi)
    me = obj.data
    out = {}
    for p in me.polygons:
        r = region(me.vertices[p.vertices[0]])
        out[r] = out.get(r, 0) + len(p.vertices) - 2
    return out


def _tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def decimate_body(body, keep):
    """keep: region -> fraction of that region's triangles to keep, e.g. {"hand": 0.36, "other": 0.75}.
    Regions are 'hand' (hand and finger bones), 'head' (head and neck) and 'other'."""
    before = tris_by_region(body)
    for name, frac in keep.items():
        if frac >= 0.999 or before.get(name, 0) == 0:
            continue
        gi = {g.index: g.name for g in body.vertex_groups}
        region = region_of(gi)
        cur = tris_by_region(body).get(name, 0)
        total = _tris(body)
        remove = cur - before[name] * frac
        if remove <= 0:
            continue
        vg = body.vertex_groups.new(name="_lod_keep")
        for v in body.data.vertices:
            vg.add([v.index], 0.0 if region(v) == name else 1.0, "REPLACE")
        m = body.modifiers.new("LOD", "DECIMATE")
        m.decimate_type = "COLLAPSE"
        m.ratio = max(0.01, (total - remove) / total)
        m.vertex_group = vg.name
        m.vertex_group_factor = 10.0
        m.invert_vertex_group = True
        m.use_symmetry = True
        m.symmetry_axis = "X"
        # the armature modifier must not be applied with it: move the decimation to the top of the stack
        set_active(body)
        bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
        bpy.ops.object.modifier_apply(modifier=m.name)
        g = body.vertex_groups.get("_lod_keep")
        if g is not None:
            body.vertex_groups.remove(g)
    after = tris_by_region(body)
    print("LOD body", {k: f"{before.get(k, 0)}->{after.get(k, 0)}" for k in sorted(set(before) | set(after))})
    return after
