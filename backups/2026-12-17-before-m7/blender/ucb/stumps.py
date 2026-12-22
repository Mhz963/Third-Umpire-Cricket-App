"""LED stumps and bails (Law 8 sizes). Wicket frame: middle stump at the origin, ground at z = 0, the wicket's
front (facing the bowler at the other end) towards -Y, stumps along X. Each stump and bail is its own object so
the game can knock them over. Stump UVs: u around (u = 0.75 faces -Y), v up (0 ground .. 1 top)."""
import bpy, bmesh, math
from mathutils import Vector
from .common import new_mesh_object

TOP = 0.7112           # 28 in above ground
R = 0.0186             # 3.72 cm diameter
SPACING = 0.0953       # outer stumps: 9 in wicket width
BURY = 0.10
LED_FROM = 0.886       # v above which the stump is the LED housing
SIDES = 18


def _lathe_z(bm, uvl, profile, mat_of, sides, v_of):
    """Revolve (r, z) points about Z. Returns rings. Faces get material index mat_of(z_mid)."""
    rings = []
    for r, z in profile:
        ring = []
        for i in range(sides):
            a = 2 * math.pi * i / sides
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        z0, z1 = profile[j][1], profile[j + 1][1]
        for i in range(sides):
            i1 = (i + 1) % sides
            f = bm.faces.new([rings[j][i], rings[j][i1], rings[j + 1][i1], rings[j + 1][i]])
            f.material_index = mat_of(0.5 * (z0 + z1))
            for l, (uu, zz) in zip(f.loops, [(i / sides, z0), ((i + 1) / sides, z0), ((i + 1) / sides, z1), (i / sides, z1)]):
                l[uvl].uv = (uu, v_of(zz))
    return rings


def stump(name, x, mats):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    # sides, then a softly domed cap with a shallow bail seat
    prof = [(R * 0.82, -BURY), (R, -BURY + 0.02), (R, 0.0), (R, 0.30), (R, TOP * LED_FROM - 0.002),
            (R, TOP * LED_FROM + 0.002), (R, TOP - 0.012), (R * 0.985, TOP - 0.005), (R * 0.93, TOP - 0.0012),
            (R * 0.75, TOP), (R * 0.35, TOP + 0.0006)]
    rings = _lathe_z(bm, uvl, prof, lambda z: 1 if z > TOP * LED_FROM else 0, SIDES, lambda z: z / TOP)
    top = bm.verts.new((0, 0, TOP + 0.0008))
    for i in range(SIDES):
        f = bm.faces.new([rings[-1][i], rings[-1][(i + 1) % SIDES], top])
        f.material_index = 1
        for l in f.loops:
            l[uvl].uv = (i / SIDES, 1.0)
    bot = bm.verts.new((0, 0, -BURY - 0.01))
    for i in range(SIDES):
        f = bm.faces.new([rings[0][(i + 1) % SIDES], rings[0][i], bot])
        for l in f.loops:
            l[uvl].uv = (i / SIDES, 0.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = new_mesh_object(name, bm)
    for m in mats:
        ob.data.materials.append(m)
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(40))
    ob.location.x = x
    return ob


def bail(name, x0, x1, mat):
    """Bail along X from x0 (short spigot end, over the middle stump) to x1 (long spigot end)."""
    L = abs(x1 - x0)
    sgn = 1 if x1 > x0 else -1
    # (distance from x0, radius): short spigot 2.06 cm, barrel 5.40 cm, long spigot 3.49 cm (scaled to L)
    k = L / 0.1095
    pts = [(0.0, 0.0), (0.0008, 0.0030), (0.003, 0.0044), (0.0206 * k - 0.002, 0.0046), (0.0206 * k + 0.001, 0.0066),
           (0.0206 * k + 0.004, 0.0083), (0.0206 * k + 0.012, 0.0088), (0.0746 * k - 0.012, 0.0088),
           (0.0746 * k - 0.004, 0.0083), (0.0746 * k - 0.001, 0.0066), (0.0746 * k + 0.002, 0.0046),
           (L - 0.003, 0.0044), (L - 0.0008, 0.0030), (L, 0.0)]
    sides = 12
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rings = []
    for d, r in pts:
        if r == 0.0:
            rings.append([bm.verts.new((x0 + sgn * d, 0, 0))])
            continue
        rings.append([bm.verts.new((x0 + sgn * d, r * math.cos(2 * math.pi * i / sides), r * math.sin(2 * math.pi * i / sides)))
                      for i in range(sides)])
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(sides):
            i1 = (i + 1) % sides
            if len(a) == 1:
                vs = [a[0], b[i], b[i1]] if sgn > 0 else [a[0], b[i1], b[i]]
            elif len(b) == 1:
                vs = [a[i], b[0], a[i1]] if sgn > 0 else [a[i1], b[0], a[i]]
            else:
                vs = [a[i], b[i], b[i1], a[i1]] if sgn > 0 else [a[i1], b[i1], b[i], a[i]]
            f = bm.faces.new(vs)
            for l in f.loops:
                l[uvl].uv = (0.5, 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = new_mesh_object(name, bm)
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(50))
    # spigots rest in the stump tops' seats
    ob.location.z = TOP + 0.0035
    return ob


def stump_cam(mat):
    """Lens window of the stump camera on the middle stump, facing the bowler."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.0058, radius2=0.0052, depth=0.003)
    ob = new_mesh_object("stump_cam", bm)
    ob.data.materials.append(mat)
    ob.rotation_euler.x = math.pi / 2
    ob.location = (0, -R - 0.0006, 0.56)
    return ob


def build(mats):
    """mats: dict stump, stump_led, bail, cam. Returns the list of objects (stumps, bails, cam)."""
    objs = [stump("stump_off", -SPACING, [mats["stump"], mats["stump_led"]]),
            stump("stump_middle", 0.0, [mats["stump"], mats["stump_led"]]),
            stump("stump_leg", SPACING, [mats["stump"], mats["stump_led"]])]
    objs.append(bail("bail_off", -0.0008, -SPACING - R * 0.85, mats["bail"]))
    objs.append(bail("bail_leg", 0.0008, SPACING + R * 0.85, mats["bail"]))
    cam = stump_cam(mats["cam"])
    cam.parent = objs[1]
    objs.append(cam)
    return objs
