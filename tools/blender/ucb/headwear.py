"""Cricket cap and umpire's sun hat, fitted to the character's own head (+ hair) through gear.Radial so they sit
correctly on any head shape. Each is one mesh skinned to the head bone, with UVs laid out for
tools/textures/gear_tex.py (cap(), umpire_hat()).
Coordinates: Blender, Z up, the character faces -Y, the character's left is +X."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from .common import bone_world, new_mesh_object, weight_to_bones
from .gear import Radial, smoothstep, DEG, TAU

UP = Vector((0.0, 0.0, 1.0))


def _head_centre(rig):
    hh, ht = bone_world(rig, "head", "head"), bone_world(rig, "head", "tail")
    return hh.lerp(ht, 0.32) + Vector((0, -0.008, 0))


def _trees(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    return [BVHTree.FromObject(o, dg) for o in objs]


def _theta(d):
    return math.atan2(d.x, -d.y)


def _front_angle(th):
    return abs(((th + math.pi) % TAU) - math.pi)  # 0 at the front .. pi at the back


def _islands(faces):
    seen, out = set(), []
    for f in faces:
        if f in seen:
            continue
        seen.add(f)
        stack, isl = [f], []
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        out.append(isl)
    return out


def _finish(bm, name, mat, rig, c, z_min, probe_dir):
    """Orient normals outward, piece by piece (in each connected piece, the face lying most in probe_dir from c
    must face away from c), build the inside test from the finished surface, then make the skinned object."""
    faces = list(bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bm.normal_update()
    for isl in _islands(faces):
        probe = max(isl, key=lambda f: (f.calc_center_median() - c).normalized().dot(probe_dir))
        if probe.normal.dot(probe.calc_center_median() - c) < 0:
            bmesh.ops.reverse_faces(bm, faces=isl)
    bm.normal_update()
    tree = BVHTree.FromBMesh(bm)

    def inside(co):
        if co.z < z_min(co):
            return False
        d = co - c
        dist = d.length
        if dist < 1e-6:
            return True
        loc, _n, _i, hd = tree.ray_cast(c, d / dist, 0.6)
        return loc is not None and hd > dist - 0.003

    obj = new_mesh_object(name, bm)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.set_sharp_from_angle(angle=55 * DEG)
    weight_to_bones(obj, rig, lambda co: {"head": 1.0})
    return obj, inside


# ------------------------------------------------------------------------------------------------- cap
def cap(rig, body, hair, face, mat, name="Cap"):
    """Six-panel cricket cap: soft crown a little off the scalp (fitted to the body, the hair is pressed under
    it), a button, a pre-curved peak and a turned-in sweat band. UVs: crown polar around (0.30, 0.50), 0.22 per
    90 deg (band at q = 1.12); peak top u 0.62..0.98 x v 0.55..0.95, underside v 0.08..0.45, inside strip
    v < 0.05. Returns (object, inside_test)."""
    c = _head_centre(rig)
    rad = Radial(c, _trees([body]))
    R = rad.field(0.0085, pinch=0.0)
    for j in range(rad.nf):
        ph = rad.f0 + (rad.f1 - rad.f0) * j / (rad.nf - 1)
        R[:, j] += 0.004 * smoothstep(15 * DEG, 80 * DEG, ph)
    z_eye = face["z_eye"]
    z_front, drop = z_eye + 0.044, 0.050

    def z_band(th):
        return z_front - drop * smoothstep(55 * DEG, 165 * DEG, _front_angle(th))

    NC, ND = 36, 9
    dth = TAU / NC
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")

    def add(vs, uvs):
        f = bm.faces.new(vs)
        for l, uv in zip(f.loops, uvs):
            l[uvl].uv = uv
        return f

    def uv_crown(th, t):
        q = 1.12 * t
        return (0.30 + 0.22 * q * math.sin(th), 0.50 - 0.22 * q * math.cos(th))

    ph_b = [rad.ph_at_z(R, j * dth, z_band(j * dth)) for j in range(NC)]
    pole = bm.verts.new(c + UP * float(np.mean(R[:, -1])))
    rings = []
    for k in range(1, ND + 1):
        t = k / ND
        rings.append([bm.verts.new(rad.p(R, j * dth, 90 * DEG - (90 * DEG - ph_b[j]) * t)) for j in range(NC)])
    for j in range(NC):
        j1 = (j + 1) % NC
        add([pole, rings[0][j], rings[0][j1]], [(0.30, 0.50), uv_crown(j * dth, 1 / ND), uv_crown((j + 1) * dth, 1 / ND)])
    for k in range(ND - 1):
        t0, t1 = (k + 1) / ND, (k + 2) / ND
        for j in range(NC):
            j1 = (j + 1) % NC
            a0, a1 = j * dth, (j + 1) * dth
            add([rings[k][j], rings[k + 1][j], rings[k + 1][j1], rings[k][j1]],
                [uv_crown(a0, t0), uv_crown(a0, t1), uv_crown(a1, t1), uv_crown(a1, t0)])
    # rolled edge and sweat band turned in against the head
    band = rings[-1]
    rim1, rim2 = [], []
    for j in range(NC):
        p = band[j].co
        out = p - c
        out.z = 0.0
        out.normalize()
        rim1.append(bm.verts.new(p - UP * 0.0032 - out * 0.0018))
        rim2.append(bm.verts.new(p + UP * 0.010 - out * 0.0058))
    for j in range(NC):
        j1 = (j + 1) % NC
        a0, a1 = j * dth, (j + 1) * dth
        add([band[j], rim1[j], rim1[j1], band[j1]], [uv_crown(a0, 1.0), uv_crown(a0, 1.07), uv_crown(a1, 1.07), uv_crown(a1, 1.0)])
        add([rim1[j], rim2[j], rim2[j1], rim1[j1]], [(0.78, 0.02), (0.78, 0.035), (0.8, 0.035), (0.8, 0.02)])

    # peak: pre-curved (the sides bend down), slightly cambered along its length, rounded front edge
    J, TH_P = 9, 74 * DEG
    us = (0.0, 0.3, 0.6, 0.85, 1.0)
    T, B, M = [], [], []
    for jj in range(-J, J + 1):
        a = jj / J
        th = a * TH_P
        base = rad.p(R, th, rad.ph_at_z(R, th, z_band(th) + 0.003))
        h = Vector((math.sin(th), -math.cos(th), 0.0))
        L = 0.004 + 0.060 * max(0.0, math.cos(a * math.pi / 2)) ** 0.55
        tilt = 18 * DEG + 18 * DEG * a * a              # pre-curved: the sides bend down
        d = h * math.cos(tilt) - UP * math.sin(tilt)
        n = UP * math.cos(tilt) + h * math.sin(tilt)
        top = [base + d * (L * u) - UP * (0.009 * u * u + 0.026 * a * a * u) for u in us]
        bot = [p - n * 0.0034 for p in top]
        mid = (top[-1] + bot[-1]) * 0.5 + d * 0.0022
        T.append([bm.verts.new(p) for p in top])
        B.append([bm.verts.new(p) for p in bot])
        M.append(bm.verts.new(mid))
    for s in range(2 * J):
        u0, u1 = 0.62 + 0.36 * s / (2 * J), 0.62 + 0.36 * (s + 1) / (2 * J)
        for k in range(len(us) - 1):
            vt0, vt1 = 0.55 + 0.40 * us[k], 0.55 + 0.40 * us[k + 1]
            vb0, vb1 = 0.08 + 0.37 * us[k], 0.08 + 0.37 * us[k + 1]
            add([T[s][k], T[s + 1][k], T[s + 1][k + 1], T[s][k + 1]], [(u0, vt0), (u1, vt0), (u1, vt1), (u0, vt1)])
            add([B[s][k + 1], B[s + 1][k + 1], B[s + 1][k], B[s][k]], [(u0, vb1), (u1, vb1), (u1, vb0), (u0, vb0)])
        add([T[s][-1], T[s + 1][-1], M[s + 1], M[s]], [(u0, 0.95), (u1, 0.95), (u1, 0.966), (u0, 0.966)])
        add([M[s], M[s + 1], B[s + 1][-1], B[s][-1]], [(u0, 0.966), (u1, 0.966), (u1, 0.45), (u0, 0.45)])
    for s in (0, 2 * J):
        loop = T[s] + [M[s]] + B[s][::-1]
        add(loop, [(0.63, 0.6)] * len(loop))

    def z_min(co):
        return z_band(_theta(co - c)) - 0.004

    press_hair(hair, rad, R, c, z_band)
    return _finish(bm, name, mat, rig, c, z_min, UP)


def press_hair(hair, rad, R, c, z_band, gap=0.0035, blend=0.018):
    """Push the hair under a cap or hat: every hair vertex above the band that lies outside the headwear's
    surface R (minus gap) moves in along its ray from c; just below the band the push fades out over blend,
    so the hair comes out from under the edge instead of through it."""
    if hair is None:
        return
    mw, mi = hair.matrix_world, hair.matrix_world.inverted()
    n = 0
    for v in hair.data.vertices:
        co = mw @ v.co
        d = co - c
        dist = d.length
        if dist < 1e-6:
            continue
        th = _theta(d)
        k = smoothstep(z_band(th) - blend, z_band(th), co.z)
        if k <= 0.0:
            continue
        ph = math.asin(max(-1.0, min(1.0, d.z / dist)))
        r = rad.r(R, th, ph) - gap
        if dist > r:
            v.co = mi @ (c + d * ((dist + (r - dist) * k) / dist))
            n += 1
    hair.data.update()
    print(f"press_hair {hair.name}: moved {n} verts")


# ------------------------------------------------------------------------------------------ umpire's hat
def umpire_hat(rig, body, hair, face, mat, name="Hat"):
    """Wide-brimmed cotton sun hat: oval crown with a rounded top, grosgrain band, a brim that droops towards
    its edge. UVs: crown wall u 0..0.5 (seam at the back) x v 0.08..0.5, crown top polar around (0.25, 0.75)
    r 0.2, band u 0.55..0.98 x v 0.88..0.96, brim top u 0.5..1 x v 0.50..0.84, underside v 0.12..0.46,
    inside v < 0.06. Returns (object, inside_test)."""
    c = _head_centre(rig)
    rad = Radial(c, _trees([body]))
    R_fit = rad.field(0.011, pinch=0.0)
    R_clear = rad.field(0.019, pinch=0.0)
    z_eye = face["z_eye"]

    def z_band(th):
        return z_eye + 0.042 - 0.022 * smoothstep(50 * DEG, 170 * DEG, _front_angle(th))

    NC = 32
    dth = TAU / NC
    ths = [-math.pi + j * dth for j in range(NC)]
    bpts = [rad.p(R_fit, th, rad.ph_at_z(R_fit, th, z_band(th))) for th in ths]
    cxy = sum((Vector((p.x, p.y, 0.0)) for p in bpts), Vector()) / NC
    dirs, rho_b = [], []
    for p in bpts:
        v = Vector((p.x, p.y, 0.0)) - cxy
        rho_b.append(v.length)
        dirs.append(v.normalized())
    H, S, DOME, TAPER = 0.084, 0.017, 0.010, 0.05    # crown height above the band, shoulder radius, top dome
    zt_mean = sum(z_band(th) for th in ths) / NC + H

    def clear(p):
        d = p - c
        r = rad.r(R_clear, _theta(d), math.asin(max(-1.0, min(1.0, d.z / d.length))))
        return c + d.normalized() * r if d.length < r else p

    def crown_pt(j, z, rho):
        return clear(Vector((cxy.x, cxy.y, 0.0)) + dirs[j] * rho + UP * z)

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")

    def add(vs, uvs):
        f = bm.faces.new(vs)
        for l, uv in zip(f.loops, uvs):
            l[uvl].uv = uv
        return f

    # crown profile rows (per column j): wall from the top of the band up, a rounded shoulder, a domed top
    RIB = 0.24                                   # band ribbon height as a fraction of the wall
    wall_ts = (RIB, 0.55, 0.82, 1.0)
    rows, row_v = [], []
    for t in wall_ts:
        row = []
        for j, th in enumerate(ths):
            zb = z_band(th)
            zt = zb + H - S
            row.append(bm.verts.new(crown_pt(j, zb + (zt - zb) * t, rho_b[j] * (1 - TAPER * t))))
        rows.append(row)
        row_v.append(0.08 + 0.40 * t)
    for k, al in enumerate((45 * DEG, 90 * DEG)):
        row = []
        for j, th in enumerate(ths):
            zb = z_band(th)
            rho_t = rho_b[j] * (1 - TAPER)
            zt = zb + H - S
            row.append(bm.verts.new(crown_pt(j, zt + S * math.sin(al), rho_t - S + S * math.cos(al))))
        rows.append(row)
        row_v.append(0.48 + 0.02 * (k + 1) / 2)
    for r in range(len(rows) - 1):
        for j in range(NC):
            j1 = (j + 1) % NC
            u0, u1 = 0.5 * j / NC, 0.5 * (j + 1) / NC
            add([rows[r][j], rows[r][j1], rows[r + 1][j1], rows[r + 1][j]],
                [(u0, row_v[r]), (u1, row_v[r]), (u1, row_v[r + 1]), (u0, row_v[r + 1])])
    # top: two inner rings and a centre, domed; tilted with the band
    top_start = rows[-1]
    tops = [top_start]
    fr = (1.0, 0.62, 0.28)
    for f in fr[1:]:
        row = []
        for j, th in enumerate(ths):
            v0 = top_start[j].co
            off = Vector((v0.x - cxy.x, v0.y - cxy.y, 0.0))
            z = v0.z + (zt_mean + DOME - v0.z) * (1 - f) + DOME * (1 - f * f) * 0.4
            row.append(bm.verts.new(clear(Vector((cxy.x, cxy.y, 0.0)) + off * f + UP * z)))
        tops.append(row)
    centre = bm.verts.new(clear(Vector((cxy.x, cxy.y, zt_mean + DOME * 1.25))))

    def uv_top(th, f):
        return (0.25 + 0.2 * f * math.sin(th), 0.75 - 0.2 * f * math.cos(th))

    for r in range(len(tops) - 1):
        for j in range(NC):
            j1 = (j + 1) % NC
            a0, a1 = ths[j], ths[j] + dth
            add([tops[r][j], tops[r][j1], tops[r + 1][j1], tops[r + 1][j]],
                [uv_top(a0, fr[r]), uv_top(a1, fr[r]), uv_top(a1, fr[r + 1]), uv_top(a0, fr[r + 1])])
    for j in range(NC):
        j1 = (j + 1) % NC
        add([tops[-1][j], tops[-1][j1], centre], [uv_top(ths[j], fr[-1]), uv_top(ths[j] + dth, fr[-1]), (0.25, 0.75)])

    # band ribbon: stands 2.6 mm proud of the crown from the band line up to the first wall row
    RO = 0.0026
    rb0, rb1 = [], []
    for j, th in enumerate(ths):
        zb = z_band(th)
        rb0.append(bm.verts.new(Vector((cxy.x, cxy.y, zb)) + dirs[j] * (rho_b[j] + RO)))
        w1 = rows[0][j].co
        rb1.append(bm.verts.new(w1 + dirs[j] * RO))
    for j in range(NC):
        j1 = (j + 1) % NC
        u0, u1 = 0.55 + 0.43 * j / NC, 0.55 + 0.43 * (j + 1) / NC
        add([rb0[j], rb0[j1], rb1[j1], rb1[j]], [(u0, 0.88), (u1, 0.88), (u1, 0.955), (u0, 0.955)])
        add([rb1[j], rb1[j1], rows[0][j1], rows[0][j]], [(u0, 0.955), (u1, 0.955), (u1, 0.965), (u0, 0.965)])

    # brim: top from the ribbon's foot out to a rounded edge, underside back to the band, sweat band inside
    W, THK = 0.071, 0.0045
    ss = (0.0, 0.34, 0.68, 1.0)
    T, Bt, M = [], [], []
    for j, th in enumerate(ths):
        zb = z_band(th)
        o = Vector((cxy.x, cxy.y, zb)) + dirs[j] * (rho_b[j] + RO)
        top = [o + dirs[j] * (W * s) - UP * (0.010 * s + 0.021 * s * s) for s in ss]
        slope = [(0.010 + 0.042 * s) for s in ss]
        bot = []
        for p, sl in zip(top, slope):
            n = (UP + dirs[j] * sl).normalized()
            bot.append(p - n * THK)
        T.append([rb0[j]] + [bm.verts.new(p) for p in top[1:]])
        Bt.append([bm.verts.new(p) for p in bot])
        M.append(bm.verts.new((top[-1] + bot[-1]) * 0.5 + dirs[j] * 0.0025))
    inner = [bm.verts.new(Vector((cxy.x, cxy.y, z_band(th) - 0.002)) + dirs[j] * (rho_b[j] - 0.009))
             for j, th in enumerate(ths)]
    for j in range(NC):
        j1 = (j + 1) % NC
        u0, u1 = 0.5 + 0.5 * j / NC, 0.5 + 0.5 * (j + 1) / NC
        for k in range(len(ss) - 1):
            vt0, vt1 = 0.50 + 0.34 * ss[k], 0.50 + 0.34 * ss[k + 1]
            vb0, vb1 = 0.12 + 0.34 * ss[k], 0.12 + 0.34 * ss[k + 1]
            add([T[j][k], T[j][k + 1], T[j1][k + 1], T[j1][k]], [(u0, vt0), (u0, vt1), (u1, vt1), (u1, vt0)])
            add([Bt[j1][k], Bt[j1][k + 1], Bt[j][k + 1], Bt[j][k]], [(u1, vb0), (u1, vb1), (u0, vb1), (u0, vb0)])
        add([T[j][-1], M[j], M[j1], T[j1][-1]], [(u0, 0.84), (u0, 0.855), (u1, 0.855), (u1, 0.84)])
        add([M[j], Bt[j][-1], Bt[j1][-1], M[j1]], [(u0, 0.47), (u0, 0.46), (u1, 0.46), (u1, 0.47)])
        add([inner[j], Bt[j][0], Bt[j1][0], inner[j1]], [(u0, 0.02), (u0, 0.05), (u1, 0.05), (u1, 0.02)])

    def z_min(co):
        return z_band(_theta(co - c)) - 0.004

    press_hair(hair, rad, R_fit, c, z_band)
    return _finish(bm, name, mat, rig, c, z_min, UP)
