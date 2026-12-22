"""Cricket gear built around the MPFB body: helmet, batting pads (gloves and bat in gloves.py / bat.py).

Each piece is a parametric surface fitted to the character's own head / leg surface (ray casts), so it sits
correctly on any body shape, has clean grid UVs for baked-style detail textures, and is skinned to the shared
skeleton. Coordinates: Blender, Z up, character faces -Y, character's left = +X."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from .common import bone_world, new_mesh_object, weight_to_bones

DEG = math.pi / 180.0
TAU = 2 * math.pi


def smoothstep(a, b, x):
    if a == b:
        return 1.0 if x >= b else 0.0
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def _kernel(sigma):
    n = max(1, int(round(3 * sigma)))
    x = np.arange(-n, n + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    return k / k.sum()


def blur2(a, s0, s1, wrap0=True):
    out = np.asarray(a, dtype=np.float64)
    if s0 > 0:
        k = _kernel(s0)
        n = len(k) // 2
        if wrap0:
            pad = np.concatenate([out[-n:], out, out[:n]], axis=0)
        else:
            pad = np.concatenate([np.repeat(out[:1], n, 0), out, np.repeat(out[-1:], n, 0)], axis=0)
        out = sum(k[i] * pad[i:i + out.shape[0]] for i in range(len(k)))
    if s1 > 0:
        k = _kernel(s1)
        n = len(k) // 2
        pad = np.concatenate([np.repeat(out[:, :1], n, 1), out, np.repeat(out[:, -1:], n, 1)], axis=1)
        out = sum(k[i] * pad[:, i:i + out.shape[1]] for i in range(len(k)))
    return out


def catmull(points, n_per):
    """Uniform Catmull-Rom through points, n_per samples per span (end point included)."""
    pts = [points[0] + (points[0] - points[1])] + list(points) + [points[-1] + (points[-1] - points[-2])]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(n_per):
            t = k / n_per
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(pts[-2].copy())
    return out


def tube(bm, path, radius, sides=6, uv_layer=None, uv=(0.0, 0.0)):
    """Open tube along a polyline with parallel-transport frames. radius: float or f(t in 0..1, angle)."""
    n = len(path)
    tang = [(path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized() for i in range(n)]
    ref = Vector((0, 0, 1)) if abs(tang[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tang[0].cross(ref).normalized()
    rings = []
    for i in range(n):
        t = tang[i]
        nrm = (nrm - t * nrm.dot(t)).normalized()
        bnm = t.cross(nrm)
        ring = []
        for s in range(sides):
            a = TAU * s / sides
            r = radius(i / (n - 1), a) if callable(radius) else radius
            ring.append(bm.verts.new(path[i] + (nrm * math.cos(a) + bnm * math.sin(a)) * r))
        rings.append(ring)
    faces = []
    for i in range(n - 1):
        for s in range(sides):
            s1 = (s + 1) % sides
            f = bm.faces.new([rings[i][s], rings[i][s1], rings[i + 1][s1], rings[i + 1][s]])
            faces.append(f)
            if uv_layer is not None:
                for l in f.loops:
                    l[uv_layer].uv = uv
    return rings, faces


# ----------------------------------------------------------------------------------------------- helmet
def _hdir(th, ph):
    cp = math.cos(ph)
    return Vector((math.sin(th) * cp, -math.cos(th) * cp, math.sin(ph)))


class Radial:
    """Radius field r(θ, φ) of the head (+hair) around a centre: θ=0 is the face direction (-Y), +θ towards +X."""

    def __init__(self, c, trees, nt=144, nf=72, f0=-55 * DEG, f1=90 * DEG, reach=0.4):
        self.c, self.nt, self.nf, self.f0, self.f1 = c, nt, nf, f0, f1
        R = np.full((nt, nf), np.nan)
        for i in range(nt):
            th = i * TAU / nt
            for j in range(nf):
                ph = f0 + (f1 - f0) * j / (nf - 1)
                d = _hdir(th, ph)
                o = c + d * reach
                best = None
                for t in trees:
                    loc, _n, _i, dist = t.ray_cast(o, -d, reach)
                    if loc is not None:
                        r = reach - dist
                        best = r if best is None else max(best, r)
                if best is not None:
                    R[i, j] = best
        for i in range(nt):  # rays that miss (under the jaw, open neck) take the value above them
            last = np.nanmax(R[i]) if np.isfinite(R[i]).any() else 0.1
            for j in range(nf - 1, -1, -1):
                if np.isnan(R[i, j]):
                    R[i, j] = last
                else:
                    last = R[i, j]
        self.head = R

    def field(self, offset, pinch=0.08, s=(5.0, 4.0)):
        """Smoothed offset surface; below the centre the walls fall almost vertically (no pinching at the jaw)."""
        R = blur2(self.head, *s) + offset
        j0 = int(round((0 - self.f0) / (self.f1 - self.f0) * (self.nf - 1)))
        for i in range(self.nt):
            ref = R[i, j0]
            for j in range(j0):
                ph = self.f0 + (self.f1 - self.f0) * j / (self.nf - 1)
                R[i, j] = max(R[i, j], ref * (1 - pinch * math.sin(-ph)) / math.cos(ph))
        return blur2(R, 1.5, 1.5)

    def r(self, R, th, ph):
        ti = (th % TAU) / TAU * self.nt
        i0 = int(math.floor(ti)) % self.nt
        i1 = (i0 + 1) % self.nt
        ft = ti - math.floor(ti)
        fj = (ph - self.f0) / (self.f1 - self.f0) * (self.nf - 1)
        fj = min(max(fj, 0.0), self.nf - 1.000001)
        j0 = int(fj)
        ff = fj - j0
        a = R[i0, j0] * (1 - ft) + R[i1, j0] * ft
        b = R[i0, j0 + 1] * (1 - ft) + R[i1, j0 + 1] * ft
        return float(a * (1 - ff) + b * ff)

    def p(self, R, th, ph):
        return self.c + _hdir(th, ph) * self.r(R, th, ph)

    def ph_at_z(self, R, th, z):
        n = 240
        pp, pz = self.f1, self.p(R, th, self.f1).z
        for k in range(1, n + 1):
            ph = self.f1 + (self.f0 - self.f1) * k / n
            q = self.p(R, th, ph).z
            if q <= z:
                t = (pz - z) / max(1e-9, pz - q)
                return pp + (ph - pp) * t
            pp, pz = ph, q
        return self.f0


def face_landmarks(body, eyes):
    mw = body.matrix_world
    gi = {g.index: g.name for g in body.vertex_groups}
    pts = []
    for v in body.data.vertices:
        if v.groups:
            g = max(v.groups, key=lambda e: e.weight)
            if gi.get(g.group) == "head":
                pts.append(mw @ v.co)
    nose = min(pts, key=lambda p: p.y)
    front = [p for p in pts if p.y < nose.y + 0.05 and abs(p.x) < 0.03]
    chin = min(front, key=lambda p: p.z)
    eb = [eyes.matrix_world @ Vector(cn) for cn in eyes.bound_box]
    z_eye = sum(p.z for p in eb) / 8
    return {"nose": nose, "chin": chin, "z_eye": z_eye}


def helmet(rig, head_objs, face, mats, name="Helmet"):
    """Shell (team colour, polar-projected UVs for vents/AO), foam liner, rubber edge trim, peak and steel grille.
    mats: dict shell, liner, trim, steel (bpy materials). Returns (object, inside_test(world_co) -> bool)."""
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(o, dg) for o in head_objs]
    hh, ht = bone_world(rig, "head", "head"), bone_world(rig, "head", "tail")
    c = hh.lerp(ht, 0.32) + Vector((0, -0.008, 0))
    rad = Radial(c, trees)
    R_out = rad.field(0.026)
    R_in = rad.field(0.012)
    # low central crest over the top, front to back
    for i in range(rad.nt):
        th = i * TAU / rad.nt
        for j in range(rad.nf):
            ph = rad.f0 + (rad.f1 - rad.f0) * j / (rad.nf - 1)
            R_out[i, j] += 0.0045 * math.exp(-(math.sin(th) / 0.10) ** 2) * smoothstep(5 * DEG, 45 * DEG, ph)

    NC, JO, ND, NW = 32, 5, 7, 5
    dth = TAU / NC
    th_open = JO * dth
    z_eq = face["z_eye"] + 0.034
    z_side = face["chin"].z + 0.036
    z_back = face["z_eye"] - 0.030
    sweep = 14 * DEG

    def z_bot(th):
        a = abs(((th + math.pi) % TAU) - math.pi)  # 0 front .. pi back
        return z_side + (z_back - z_side) * smoothstep(62 * DEG, 150 * DEG, a)

    NWC = NC - 2 * JO + 1  # wall columns: +th_open around the back to -th_open

    def points(R, nd):
        ph_eq = [rad.ph_at_z(R, j * dth, z_eq) for j in range(NC)]
        pole = c + Vector((0, 0, 1)) * float(np.mean(R[:, -1]))
        rings = []
        for k in range(1, nd + 1):
            t = k / nd
            rings.append([(j * dth, rad.p(R, j * dth, 90 * DEG - (90 * DEG - ph_eq[j]) * t)) for j in range(NC)])
        walls = []
        for r in range(1, NW + 1):
            t = r / NW
            a0 = th_open - sweep * t
            row = []
            for m in range(NWC):
                th = a0 + (TAU - 2 * a0) * m / (NWC - 1)
                z = z_eq + (z_bot(th) - z_eq) * t
                row.append((th, rad.p(R, th, rad.ph_at_z(R, th, z))))
            walls.append(row)
        return pole, rings, walls

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")

    def polar_uv(th, p):
        q = math.acos(max(-1.0, min(1.0, (p - c).normalized().z))) / (90 * DEG)
        return (0.5 + 0.3 * q * math.sin(th), 0.5 - 0.3 * q * math.cos(th))

    def surface(R, mat_index, flip, nd=ND):
        pole, rings, walls = points(R, nd)
        vp = bm.verts.new(pole)
        V = [[bm.verts.new(p) for _, p in ring] for ring in rings]
        TH = [[th for th, _ in ring] for ring in rings]
        W = [V[nd - 1][JO:NC - JO + 1]] + [[bm.verts.new(p) for _, p in row] for row in walls]
        THW = [TH[nd - 1][JO:NC - JO + 1]] + [[th for th, _ in row] for row in walls]
        faces = []

        def add(vs, ths):
            if flip:
                vs, ths = vs[::-1], ths[::-1]
            f = bm.faces.new(vs)
            f.material_index = mat_index
            for l, th in zip(f.loops, ths):
                l[uvl].uv = polar_uv(th, l.vert.co) if mat_index == 0 else (0.02, 0.02)
            faces.append(f)

        for j in range(NC):
            j1 = (j + 1) % NC
            add([vp, V[0][j], V[0][j1]], [TH[0][j], TH[0][j], TH[0][j1] if j1 else TAU])
        for k in range(nd - 1):
            for j in range(NC):
                j1 = (j + 1) % NC
                t1 = TH[k][j1] if j1 else TAU
                add([V[k][j], V[k + 1][j], V[k + 1][j1], V[k][j1]], [TH[k][j], TH[k][j], t1, t1])
        for r in range(NW):
            for m in range(NWC - 1):
                add([W[r][m], W[r + 1][m], W[r + 1][m + 1], W[r][m + 1]],
                    [THW[r][m], THW[r + 1][m], THW[r + 1][m + 1], THW[r][m + 1]])
        # boundary loop (face opening brow edge -> right front edge down -> bottom edge -> left front edge up)
        loop, inward = [], []
        for j in [5, 4, 3, 2, 1, 0, 31, 30, 29, 28, 27]:
            loop.append(V[nd - 1][j]); inward.append(V[nd - 2][j])
        for r in range(1, NW + 1):
            loop.append(W[r][NWC - 1]); inward.append(W[r][NWC - 2])
        for m in range(NWC - 2, -1, -1):
            loop.append(W[NW][m]); inward.append(W[NW - 1][m])
        for r in range(NW - 1, 0, -1):
            loop.append(W[r][0]); inward.append(W[r][1])
        return faces, loop, inward

    f_out, loop_o, in_o = surface(R_out, 0, False)
    f_in, loop_i, _ = surface(R_in, 1, True, nd=4)  # the liner's crown is never seen: coarser rings
    rim = []
    n = len(loop_o)
    mids = []
    for i in range(n):
        e = (loop_o[i].co - in_o[i].co).normalized()
        mids.append(bm.verts.new((loop_o[i].co + loop_i[i].co) * 0.5 + e * 0.004))
    for i in range(n):
        i1 = (i + 1) % n
        for vs in ([loop_o[i], loop_o[i1], mids[i1], mids[i]], [mids[i], mids[i1], loop_i[i1], loop_i[i]]):
            f = bm.faces.new(vs)
            f.material_index = 2
            for l in f.loops:
                l[uvl].uv = (0.02, 0.02)
            rim.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=f_out + f_in + rim)
    shell_tree = BVHTree.FromBMesh(bm)

    # ---- peak
    J = 6
    tilt = 14 * DEG
    tops, bots, mids_p = [], [], []
    for j in range(-J, J + 1):
        th = j * dth
        a = abs(j) / J
        L = 0.003 + 0.054 * max(0.0, math.cos(a * math.pi / 2)) ** 0.75
        bt = rad.p(R_out, th, rad.ph_at_z(R_out, th, z_eq + 0.011 - 0.007 * a * a))
        bb = rad.p(R_out, th, rad.ph_at_z(R_out, th, z_eq - 0.006 + 0.009 * a * a))
        d = Vector((math.sin(th) * math.cos(tilt), -math.cos(th) * math.cos(tilt), -math.sin(tilt)))
        us = (0.0, 0.4, 0.75, 1.0)
        T = [bt + d * (L * u) + Vector((0, 0, -0.009 * u * u)) for u in us]
        tip_b = T[-1] + Vector((0, 0, -0.0055 * (1 - 0.6 * a * a)))
        B = [bb.lerp(tip_b, u) + Vector((0, 0, -0.003 * math.sin(u * math.pi))) for u in us]
        M = (T[-1] + tip_b) * 0.5 + d * 0.0035
        tops.append([bm.verts.new(p) for p in T])
        bots.append([bm.verts.new(p) for p in B])
        mids_p.append(bm.verts.new(M))
    pk = []

    def pface(vs):
        f = bm.faces.new(vs)
        f.material_index = 0
        for l in f.loops:
            l[uvl].uv = (0.03, 0.03)
        pk.append(f)

    for j in range(2 * J):
        for k in range(3):
            pface([tops[j][k], tops[j + 1][k], tops[j + 1][k + 1], tops[j][k + 1]])
            pface([bots[j][k + 1], bots[j + 1][k + 1], bots[j + 1][k], bots[j][k]])
        pface([tops[j][3], tops[j + 1][3], mids_p[j + 1], mids_p[j]])
        pface([mids_p[j], mids_p[j + 1], bots[j + 1][3], bots[j][3]])
        pface([bots[j][0], bots[j + 1][0], tops[j + 1][0], tops[j][0]])
    for j in (0, 2 * J):
        ring = tops[j] + [mids_p[j]] + bots[j][::-1]
        pface(ring)
    bmesh.ops.recalc_face_normals(bm, faces=pk)

    # ---- steel grille (bars attach into the side panels just behind their front edge)
    def attach(z, side):
        t = max(0.0, min(1.0, (z_eq - z) / (z_eq - z_side)))
        th = (th_open - sweep * t) * side
        return rad.p(R_out, th, rad.ph_at_z(R_out, th, z))

    nose, chin = face["nose"], face["chin"]
    zt, zm = face["z_eye"] - 0.040, face["z_eye"] - 0.084
    yf = nose.y - 0.031

    def hbar(z, yfront, over=1.1):
        pl, pr = attach(z, 1), attach(z, -1)
        A = (pl.x - pr.x) * 0.5 - 0.004
        yc = (pl.y + pr.y) * 0.5
        B = yc - yfront
        pts = []
        for k in range(15):
            b = (-over + 2 * over * k / 14) * math.pi / 2
            pts.append(Vector((A * math.sin(b), yc - B * math.cos(b), z + 0.003 * math.cos(b))))
        return pts

    top_bar = hbar(zt, yf)
    mid_bar = hbar(zm, yf + 0.002)
    cl, cr = attach(z_side + 0.006, 1), attach(z_side + 0.006, -1)
    cA, cyc = (cl.x - cr.x) * 0.5 - 0.004, (cl.y + cr.y) * 0.5
    cz0 = (cl.z + cr.z) * 0.5
    chin_c = Vector((0, chin.y - 0.024, chin.z - 0.020))
    chin_bar = []
    for k in range(15):
        b = (-1.08 + 2.16 * k / 14) * math.pi / 2
        cb = max(0.0, math.cos(b))
        chin_bar.append(Vector((cA * math.sin(b), cyc - (cyc - chin_c.y) * cb, cz0 - (cz0 - chin_c.z) * cb ** 1.3)))
    steel = []
    for path in (top_bar, mid_bar, chin_bar):
        _, fs = tube(bm, catmull(path, 2), 0.0034, sides=6, uv_layer=uvl, uv=(0.04, 0.04))
        steel += fs

    def on_bar(bar, b_frac):  # point on an elliptical bar at fraction (-1..1 of the half span)
        k = (b_frac / 1.1 + 1) * 7
        i = int(math.floor(k))
        i = max(0, min(13, i))
        return bar[i].lerp(bar[i + 1], k - i)

    for frac in (-0.36, 0.0, 0.36):
        p0 = on_bar(top_bar, frac) + Vector((0, 0, 0.004))
        p1 = on_bar(mid_bar, frac)
        cb = chin_bar[int(round((frac / 1.08 + 1) * 7))]
        p2 = cb + Vector((0, 0, -0.002))
        pm = p1.lerp(p2, 0.5) + Vector((0, -0.006 * math.cos(frac * 2), 0))
        _, fs = tube(bm, catmull([p0, p1, pm, p2], 3), 0.0032, sides=6, uv_layer=uvl, uv=(0.04, 0.04))
        steel += fs
    for f in steel:
        f.material_index = 3

    obj = new_mesh_object(name, bm)
    for m in (mats["shell"], mats["liner"], mats["trim"], mats["steel"]):
        obj.data.materials.append(m)
    for p in obj.data.polygons:
        p.use_smooth = True
    weight_to_bones(obj, rig, lambda co: {"head": 1.0})

    def inside(co):
        d = co - c
        dist = d.length
        if dist < 1e-6:
            return True
        loc, _n, _i, hd = shell_tree.ray_cast(c, d / dist, 0.5)
        return loc is not None and hd > dist - 0.004

    return obj, inside


# ----------------------------------------------------------------------------------------------- pads
def _leg_axis(rig, side):
    hip = bone_world(rig, f"thigh_{side}")
    knee = bone_world(rig, f"calf_{side}")
    ankle = bone_world(rig, f"foot_{side}")

    def at(z):
        if z <= knee.z:
            t = (z - ankle.z) / (knee.z - ankle.z)
            p, a = ankle.lerp(knee, t), (knee - ankle).normalized()
        else:
            t = (z - knee.z) / (hip.z - knee.z)
            p, a = knee.lerp(hip, t), (hip - knee).normalized()
        return p, a
    return hip, knee, ankle, at


def batting_pads(rig, leg_objs, mat, name="Pads", top_h=0.255, front=1.0, wing=1.0, straps=None):
    """Two pads (left/right in one object): vertical bolsters + knee roll in the detail textures, real
    silhouette in the mesh (knee roll bulge, side wings, instep flap, three back straps).
    top_h: height above the knee; front, wing: thickness / side-wing scale; straps: heights as (bone, offset)
    pairs (default: ankle +0.125, knee -0.13, knee +0.16). The wicket-keeper uses shorter, lighter pads."""
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(o, dg) for o in leg_objs]
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    side_of_vert = {}
    NA, NZ = 16, 20
    AMAX = 105 * DEG
    all_faces = []
    for side in "lr":
        sgn = 1.0 if side == "l" else -1.0
        hip, knee, ankle, at = _leg_axis(rig, side)
        z_foot = ankle.z - 0.006
        z_top = knee.z + top_h

        def frame(z):
            p, a = at(z)
            f = Vector((0, -1, 0))
            f = (f - a * f.dot(a)).normalized()
            o = a.cross(f).normalized() * sgn
            return p, f, o

        def leg_r(z, al):
            p, f, o = frame(z)
            d = f * math.cos(al) + o * math.sin(al)
            best = None
            for t in trees:
                loc, _n, _i, dist = t.ray_cast(p + d * 0.16, -d, 0.16)
                if loc is not None:
                    r = 0.16 - dist
                    best = r if best is None else max(best, r)
            return best

        # leg radius field on a fine grid, smoothed (wrinkles out)
        zs = np.linspace(ankle.z + 0.045, z_top + 0.02, 48)
        als = np.linspace(-AMAX - 10 * DEG, AMAX + 10 * DEG, 31)
        RL = np.full((len(zs), len(als)), np.nan)
        for i, z in enumerate(zs):
            for j, al in enumerate(als):
                r = leg_r(float(z), float(al))
                if r is not None:
                    RL[i, j] = r
        fill = np.nanmedian(RL)
        RL = np.where(np.isfinite(RL), RL, fill)
        RL = blur2(RL, 2.0, 3.0, wrap0=False)

        def rl(z, al):
            zc = min(max(z, zs[0]), zs[-1])
            fi = (zc - zs[0]) / (zs[-1] - zs[0]) * (len(zs) - 1)
            fj = (min(max(al, als[0]), als[-1]) - als[0]) / (als[-1] - als[0]) * (len(als) - 1)
            i0, j0 = min(int(fi), len(zs) - 2), min(int(fj), len(als) - 2)
            ti, tj = fi - i0, fj - j0
            a = RL[i0, j0] * (1 - tj) + RL[i0, j0 + 1] * tj
            b = RL[i0 + 1, j0] * (1 - tj) + RL[i0 + 1, j0 + 1] * tj
            return float(a * (1 - ti) + b * ti)

        def front_t(z):
            return _front_t(z) * front

        def _front_t(z):
            k = knee.z
            t = 0.018
            t += (0.030 - 0.018) * smoothstep(ankle.z + 0.03, ankle.z + 0.09, z)
            t += 0.017 * math.exp(-((z - (k + 0.015)) / 0.040) ** 2)
            t -= (0.030 - 0.023) * smoothstep(k + 0.06, k + 0.10, z)
            t -= 0.008 * smoothstep(z_top - 0.07, z_top, z)
            return t

        def thickness(z, al):
            return 0.010 + (front_t(z) - 0.010) * smoothstep(100 * DEG, 50 * DEG, abs(al))

        def z_range(al):
            u = abs(al) / AMAX
            lo = z_foot + 0.050 * u ** 1.7
            hi = z_top - 0.070 * u ** 2
            return lo, hi

        def outer_pt(al, z):
            p, f, o = frame(z)
            zr = max(z, ankle.z + 0.05)
            D = rl(zr, 0.0) + 0.004 + front_t(z)
            W = rl(zr, 90 * DEG) + 0.004 + wing * (0.016 + 0.010 * math.exp(-((z - (knee.z + 0.015)) / 0.05) ** 2))
            W *= 1.0 - 0.12 * smoothstep(knee.z + 0.10, z_top, z)
            n = 3.0
            x, y = math.sin(al), math.cos(al)
            xs = math.copysign(abs(x) ** (2 / n), x)
            ys = math.copysign(abs(y) ** (2 / n), y)
            q = p + f * (ys * D) + o * (xs * W)
            # never closer to the leg than the minimum shell thickness
            dv = q - p
            dv -= (dv.dot(_axis(z))) * _axis(z)
            rmin = rl(zr, al) + 0.004 + 0.010
            if dv.length < rmin:
                q = p + dv.normalized() * rmin
            if z < ankle.z + 0.05:  # instep flap: tilts forward over the shoe
                drop = ankle.z + 0.05 - z
                q += f * (0.62 * drop * max(0.0, math.cos(al)) ** 0.5)
                q.z = z
            return q

        def _axis(z):
            return at(z)[1]

        grid = []
        for i in range(NA + 1):
            al = -AMAX + 2 * AMAX * i / NA
            lo, hi = z_range(al)
            col = []
            for k in range(NZ + 1):
                t = k / NZ
                z = lo + (hi - lo) * t
                v = bm.verts.new(outer_pt(al, z))
                side_of_vert[v] = (side, z, al)
                col.append((v, (i / NA, (z - z_foot) / (z_top - z_foot))))
            grid.append(col)
        faces = []
        for i in range(NA):
            for k in range(NZ):
                a, b, c2, d = grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1]
                vs = [a, b, c2, d] if sgn > 0 else [b, a, d, c2]
                f = bm.faces.new([x[0] for x in vs])
                for l, x in zip(f.loops, vs):
                    l[uvl].uv = (x[1][0] if sgn > 0 else x[1][0], x[1][1])
                faces.append(f)
        # rim: boundary of the grid rolls back towards the leg (rounded thick edge)
        loop = [grid[i][0] for i in range(NA + 1)] + [grid[NA][k] for k in range(1, NZ + 1)] + \
               [grid[i][NZ] for i in range(NA - 1, -1, -1)] + [grid[0][k] for k in range(NZ - 1, 0, -1)]
        center = sum((x[0].co for col in grid for x in col), Vector()) / ((NA + 1) * (NZ + 1))
        rim1, rim2 = [], []
        for v, uv in loop:
            _s, z, al = side_of_vert[v]
            p, f, o = frame(max(z, ankle.z + 0.05))
            d = f * math.cos(al) + o * math.sin(al)
            out = (v.co - center)
            out = (out - d * out.dot(d)).normalized()
            t = max(0.010, (v.co - p).length - rl(max(z, ankle.z + 0.05), al) - 0.004)
            v1 = bm.verts.new(v.co - d * (t * 0.55) + out * 0.0035)
            v2 = bm.verts.new(v.co - d * (t * 1.0) - out * 0.006)
            side_of_vert[v1] = side_of_vert[v2] = (side, z, al)
            rim1.append((v1, uv)); rim2.append((v2, uv))
        n = len(loop)
        for i in range(n):
            i1 = (i + 1) % n
            for A, B in ((loop, rim1), (rim1, rim2)):
                vs = [A[i], A[i1], B[i1], B[i]]
                f = bm.faces.new([x[0] for x in vs])
                for l, x in zip(f.loops, vs):
                    l[uvl].uv = x[1]
                faces.append(f)
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        # orient outward: the front-most face must face forward
        fr = max(faces[:NA * NZ], key=lambda f: -f.calc_center_median().y)
        if fr.normal.y > 0:
            bmesh.ops.reverse_faces(bm, faces=faces)
        all_faces += faces

        # straps around the back of the leg
        strap_z = [ankle.z + 0.125, knee.z - 0.13, knee.z + 0.16] if straps is None else \
            [(ankle.z if b == "ankle" else knee.z) + off for b, off in straps]
        for zs_ in strap_z:
            pts = []
            for k in range(11):
                al = AMAX - 6 * DEG + (TAU - 2 * (AMAX - 6 * DEG)) * k / 10
                p, f, o = frame(zs_)
                d = f * math.cos(al) + o * math.sin(al)
                r = leg_r(zs_, al) or 0.06
                pts.append(p + d * (r + 0.005))
            top = [bm.verts.new(q + Vector((0, 0, 0.017))) for q in pts]
            bot = [bm.verts.new(q + Vector((0, 0, -0.017))) for q in pts]
            for v in top + bot:
                side_of_vert[v] = (side, zs_, 180 * DEG)
            sf = []
            for k in range(10):
                f = bm.faces.new([bot[k], bot[k + 1], top[k + 1], top[k]])
                for l in f.loops:
                    l[uvl].uv = (0.985, 0.985)
                sf.append(f)
            p, _f, _o = frame(zs_)
            if (sf[5].calc_center_median() - p).dot(sf[5].normal) < 0:
                bmesh.ops.reverse_faces(bm, faces=sf)
            all_faces += sf

    obj = new_mesh_object(name, bm)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    # weights from height along the leg
    me = obj.data
    knees = {s: bone_world(rig, f"calf_{s}").z for s in "lr"}
    ankles = {s: bone_world(rig, f"foot_{s}").z for s in "lr"}

    def wfn(co):
        s = "l" if co.x > 0 else "r"
        k, a = knees[s], ankles[s]
        wt = smoothstep(k - 0.03, k + 0.09, co.z)
        wf = 0.55 * smoothstep(a + 0.035, a - 0.015, co.z)
        wc = max(0.0, 1.0 - wt - wf)
        return {f"thigh_{s}": wt, f"calf_{s}": wc, f"foot_{s}": wf}

    weight_to_bones(obj, rig, wfn)
    return obj
