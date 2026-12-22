"""Cricket bat (Law 5 sizes): flat face, bowed spine with the swell low in the blade, thick rounded edges, toe,
sloping shoulders into a round handle with a rubber grip. Built in its own frame: toe centre at the origin,
handle along +Z, hitting face towards -Y, width along X. UVs: u around the section, v along the length."""
import bpy, bmesh, math
from mathutils import Vector
from .common import new_mesh_object
from .gear import smoothstep, TAU

LENGTH = 0.860
BLADE = 0.560
WIDTH = 0.106


def handle_back():
    """How far the handle's centre line sits behind the bat's origin axis (towards the back of the blade, +Y): the
    handle is centred on the blade's depth at the splice, while the origin axis runs along the hitting face."""
    return _profile(0.55)[1] * 0.5


def _profile(z):
    """Edge thickness and spine depth (m) at height z along the blade."""
    edge = 0.022 + 0.016 * smoothstep(0.0, 0.10, z) - 0.010 * smoothstep(0.32, 0.53, z)
    spine = 0.030 + 0.032 * math.exp(-((z - 0.205) / 0.17) ** 2) + 0.010 * smoothstep(0.0, 0.08, z)
    spine -= 0.012 * smoothstep(0.42, 0.55, z)
    return edge, max(spine, edge + 0.004)


def _blade_section(z, n_face=5, n_back=7):
    e, d = _profile(z)
    hw = WIDTH / 2
    r = min(0.006, e * 0.3)
    pts = []
    for i in range(n_face):  # face, left (-X) to right (+X), slightly cambered
        x = -hw + r + (2 * hw - 2 * r) * i / (n_face - 1)
        pts.append((x, -0.0015 * (1 - (x / hw) ** 2)))
    pts += [(hw - r * 0.3, r * 0.35), (hw, e * 0.5), (hw - r * 0.3, e - r * 0.35)]
    for i in range(n_back):  # back, right to left: edge -> spine -> edge
        u = 0.85 - 1.7 * i / (n_back - 1)
        x = hw * u
        y = e + (d - e) * (1 - abs(u) ** 1.6) ** 1.1
        pts.append((x, y))
    pts += [(-hw + r * 0.3, e - r * 0.35), (-hw, e * 0.5), (-hw + r * 0.3, r * 0.35)]
    return pts


def _handle_section(rx, ry, cy, n):
    pts = []
    for i in range(n):
        a = TAU * i / n
        # start at the face side (-Y) on the left, same ordering direction as the blade section
        pts.append((-rx * math.cos(a - math.pi / 2 + math.pi), cy - ry * math.sin(a + math.pi) * -1))
    return pts


def build(mat, name="Bat"):
    n = len(_blade_section(0.1))
    stations = [0.0, 0.004, 0.012, 0.03, 0.08, 0.14, 0.205, 0.27, 0.33, 0.39, 0.45, 0.50, 0.53, 0.55]
    secs = []
    for z in stations:
        s = _blade_section(max(z, 0.001))
        if z < 0.012:  # rounded toe
            k = 0.93 + 0.07 * (z / 0.012)
            s = [(x * k, y * (0.85 + 0.15 * z / 0.012) + 0.002 * (1 - z / 0.012)) for x, y in s]
        secs.append((z, s, 0))
    # shoulders: blade section morphs into the round handle (splice)
    e, d = _profile(0.55)
    cy = d * 0.5
    for z in (0.565, 0.58, 0.595, 0.61):
        t = smoothstep(0.55, 0.61, z)
        bs = _blade_section(0.55)
        hs = []
        for i in range(n):
            a = TAU * i / n + math.pi  # angle matched to section ordering (face first)
            hs.append((0.0175 * math.cos(a) * -1, cy - 0.0175 * math.sin(a)))
        # align: order both by angle around the centre so points pair up
        def ang(p):
            return math.atan2(p[1] - cy, p[0])
        bs_sorted = sorted(bs, key=ang)
        hs_sorted = sorted(hs, key=ang)
        mixed = [(bx + (hx - bx) * t, by + (hy - by) * t) for (bx, by), (hx, hy) in zip(bs_sorted, hs_sorted)]
        secs.append((z, mixed, 1))
    # handle with grip
    for z in (0.63, 0.66, 0.72, 0.78, 0.82, 0.845, 0.855, LENGTH):
        r = 0.0175 if z < 0.64 else 0.0195
        if z >= 0.845:
            r *= 0.94 if z < 0.855 else (0.80 if z < LENGTH else 0.45)
        hs = []
        for i in range(n):
            a = TAU * i / n + math.pi
            hs.append((r * 1.04 * math.cos(a) * -1, cy - r * math.sin(a)))
        hs = sorted(hs, key=lambda p: math.atan2(p[1] - cy, p[0]))
        secs.append((z, hs, 2))
    # the blade sections must also be angle-sorted so the loft does not twist at the shoulders
    fixed = []
    for z, s, kind in secs:
        cyz = cy if kind else (_profile(z)[1] * 0.5)
        fixed.append((z, sorted(s, key=lambda p: math.atan2(p[1] - cyz, p[0]))))

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rings = [[bm.verts.new((x, y, z)) for x, y in s] for z, s in fixed]
    for i in range(len(rings) - 1):
        z0, z1 = fixed[i][0] / LENGTH, fixed[i + 1][0] / LENGTH
        for k in range(n):
            k1 = (k + 1) % n
            f = bm.faces.new([rings[i][k], rings[i + 1][k], rings[i + 1][k1], rings[i][k1]])
            for l, uv in zip(f.loops, [(k / n, z0), (k / n, z1), ((k + 1) / n, z1), ((k + 1) / n, z0)]):
                l[uvl].uv = uv
    # caps
    for ring, z, up in ((rings[0], 0.0, False), (rings[-1], LENGTH, True)):
        c = sum((v.co for v in ring), Vector()) / len(ring)
        cv = bm.verts.new(c + Vector((0, 0, 0.004 if up else -0.001)))
        for k in range(n):
            k1 = (k + 1) % n
            vs = [ring[k], ring[k1], cv] if up else [ring[k1], ring[k], cv]
            f = bm.faces.new(vs)
            for l in f.loops:
                l[uvl].uv = (0.5, 0.999 if up else 0.001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = new_mesh_object(name, bm)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        obj.data.set_sharp_from_angle(angle=math.radians(50))
    except Exception:
        pass
    return obj
