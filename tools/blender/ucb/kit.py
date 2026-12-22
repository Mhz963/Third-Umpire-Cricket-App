"""Kit atlas UVs (second UV set "kit" -> glTF TEXCOORD_1).

The runtime paints team colours, trims, the chest team name and the back surname + number into a canvas laid out
in this atlas, so any team / name / number works without new textures.

Atlas layout (u right, v up, 1 unit ~ 1 m so text is not stretched):
  shirt torso   v 0.00-0.70  cylindrical: u = 0.25 front centre, 0.50 left side, 0.75 back centre, 0/1 right side
  shirt collar  v 0.70-0.74  (whole collar -> trim strip)
  left sleeve   v 0.76-1.00, u 0.00-0.48     right sleeve  v 0.76-1.00, u 0.52-1.00
  trousers      separate mesh, own atlas: left leg u 0.00-0.50, right leg u 0.50-1.00, v = 0 ankle .. 1 waist,
                outer seam at u 0.375 (left) / 0.875 (right)... see KIT_LAYOUT in the web code.
"""
import bpy, bmesh, math
from mathutils import Vector
from .common import bone_world

TAU = math.tau


def _group_weights(obj):
    names = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        d = {}
        for g in v.groups:
            n = names.get(g.group)
            if n:
                d[n] = d.get(n, 0.0) + g.weight
        out.append(d)
    return out


def uv_islands(obj, uv_index=0):
    """Faces grouped into islands of the given UV map (faces joined across edges whose UVs match)."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv[uv_index]
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in bm.edges:
        lf = e.link_faces
        if len(lf) != 2:
            continue
        f1, f2 = lf
        a = {l.vert.index: tuple(round(c, 5) for c in l[uvl].uv) for l in f1.loops}
        b = {l.vert.index: tuple(round(c, 5) for c in l[uvl].uv) for l in f2.loops}
        if all(a[v.index] == b[v.index] for v in e.verts):
            parent[find(f1.index)] = find(f2.index)
    groups = {}
    for f in bm.faces:
        groups.setdefault(find(f.index), []).append(f.index)
    bm.free()
    return list(groups.values())


def _fix_wrap(us):
    if max(us) - min(us) > 0.5:
        return [u + 1.0 if u < 0.5 else u for u in us]
    return us


def kit_uv_shirt(shirt, rig, collar_drop=0.035):
    mw = shirt.matrix_world
    me = shirt.data
    W = _group_weights(shirt)
    co = [mw @ v.co for v in me.vertices]
    zs = [c.z for c in co]
    z_hem = min(zs)
    neck = bone_world(rig, "neck_01")
    z_top = neck.z
    cx = 0.0
    cy = bone_world(rig, "spine_03").y
    sh = {s: bone_world(rig, f"upperarm_{s}") for s in "lr"}
    el = {s: bone_world(rig, f"lowerarm_{s}") for s in "lr"}

    # classify by the garment's own UV islands: the pattern pieces (body, sleeves, collar, buttons) are separate
    islands = uv_islands(shirt)
    classes = {}
    for fs in islands:
        pts = [co[i] for fi in fs for i in me.polygons[fi].vertices]
        xc = sum(p.x for p in pts) / len(pts)
        zmin = min(p.z for p in pts)
        if len(fs) < 12:
            c = "button"
        elif abs(xc) > 0.15:
            c = "sleeve_l" if xc > 0 else "sleeve_r"
        elif zmin > neck.z - 0.1:
            c = "collar"
        else:
            c = "torso"
        for fi in fs:
            classes[fi] = c
    print("kit_uv_shirt islands:", sorted((len(fs), classes[fs[0]]) for fs in islands))
    uv = me.uv_layers.get("kit") or me.uv_layers.new(name="kit")
    # sleeve extent along the arm, so the cuff trim lands at the sleeve end
    trange = {}
    for s in "lr":
        a, b = sh[s], el[s]
        axis = (b - a).normalized()
        ts = [(co[i] - a).dot(axis) for f in me.polygons if classes[f.index] == "sleeve_" + s for i in f.vertices]
        trange[s] = (min(ts), max(ts)) if ts else (-0.06, 0.18)
    for f in me.polygons:
        c = classes[f.index]
        loops = list(f.loop_indices)
        pts = [co[me.loops[li].vertex_index] for li in loops]
        if c == "button":
            for li in loops:
                uv.data[li].uv = (0.985, 0.745)
            continue
        if c == "torso" or c == "collar":
            us = [0.25 + math.atan2(p.x - cx, -(p.y - cy)) / TAU for p in pts]
            us = [u % 1.0 for u in us]
            us = _fix_wrap(us)
            if c == "torso":
                vs = [max(0.0, min(0.70, (p.z - z_hem))) for p in pts]
            else:
                vs = [0.70 + 0.04 * max(0.0, min(1.0, (p.z - (z_top - collar_drop - 0.06)) / 0.12)) for p in pts]
        else:
            s = c[-1]
            a, b = sh[s], el[s]
            axis = (b - a).normalized()
            # stable frame around the arm: 'up' = world Z projected
            up = Vector((0, 0, 1))
            side = axis.cross(up).normalized()
            up2 = side.cross(axis).normalized()
            u0 = 0.0 if s == "l" else 0.52
            us, vs = [], []
            for p in pts:
                d = p - a
                t = d.dot(axis)
                ang = math.atan2(d.dot(side), d.dot(up2))  # 0 = top of the arm
                us.append(u0 + 0.48 * ((ang / TAU) % 1.0))
                t0, t1 = trange[s]
                vs.append(0.76 + 0.24 * max(0.0, min(1.0, (t - t0) / max(1e-3, t1 - t0))))
            if max(us) - min(us) > 0.24:
                us = [u + 0.48 if u < u0 + 0.24 else u for u in us]
        for li, u, v in zip(loops, us, vs):
            uv.data[li].uv = (u, v)
    return uv


def kit_uv_trousers(trousers, rig):
    mw = trousers.matrix_world
    me = trousers.data
    co = [mw @ v.co for v in me.vertices]
    z_waist = max(c.z for c in co)
    z_ankle = min(c.z for c in co)
    hip = {s: bone_world(rig, f"thigh_{s}") for s in "lr"}
    knee = {s: bone_world(rig, f"calf_{s}") for s in "lr"}
    foot = {s: bone_world(rig, f"foot_{s}") for s in "lr"}
    uv = me.uv_layers.get("kit") or me.uv_layers.new(name="kit")
    for f in me.polygons:
        loops = list(f.loop_indices)
        pts = [co[me.loops[li].vertex_index] for li in loops]
        xc = sum(p.x for p in pts) / len(pts)
        s = "l" if xc > 0 else "r"
        u0 = 0.0 if s == "l" else 0.5
        us, vs = [], []
        for p in pts:
            # axis: hip->foot, centre interpolated along height
            k = max(0.0, min(1.0, (hip[s].z - p.z) / max(1e-3, hip[s].z - foot[s].z)))
            centre = hip[s].lerp(foot[s], k)
            ang = math.atan2(p.x - centre.x, -(p.y - centre.y))  # 0 = front of the leg
            if s == "r":
                ang = -ang  # mirror so the outer seam is at the same atlas offset on both legs
            us.append(u0 + 0.5 * ((0.25 + ang / TAU) % 1.0))
            vs.append((p.z - z_ankle) / max(1e-3, z_waist - z_ankle))
        if max(us) - min(us) > 0.25:
            us = [u + 0.5 if u < u0 + 0.25 else u for u in us]
        for li, u, v in zip(loops, us, vs):
            uv.data[li].uv = (u, v)
    return uv


def decimate(obj, ratio, name="Decimate"):
    m = obj.modifiers.new(name, "DECIMATE")
    m.decimate_type = "COLLAPSE"
    m.ratio = ratio
    m.use_collapse_triangulate = False
    m.delimit = {"SEAM", "UV"} if hasattr(m, "delimit") else set()
    # put it before the armature modifier so it's applied on the rest shape
    bpy.context.view_layer.objects.active = obj
    while obj.modifiers[0].name != m.name:
        bpy.ops.object.modifier_move_up(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)
