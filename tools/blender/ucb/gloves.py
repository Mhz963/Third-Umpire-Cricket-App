"""Batting gloves: rolled ("sausage") fingers and thumb skinned to the finger bones so grip animation works,
a padded back-of-hand block and a wrist cuff. Sized from the character's own hand bones."""
import bpy, bmesh, math
from mathutils import Vector
from .common import bone_world, new_mesh_object
from .gear import catmull, smoothstep, TAU

FINGERS = ("index", "middle", "ring", "pinky")
RADII = {"index": 0.0118, "middle": 0.0123, "ring": 0.0115, "pinky": 0.0101, "thumb": 0.0128}


def hand_frame(get, s):
    """get(name) -> bone head position. Returns wrist, finger dir F, pinky->index dir Lh, dorsal D."""
    H = get(f"hand_{s}")
    F = (get(f"middle_01_{s}") - H).normalized()
    Lh = get(f"index_01_{s}") - get(f"pinky_01_{s}")
    Lh = (Lh - F * Lh.dot(F)).normalized()
    D = (Lh.cross(F) if s == "l" else F.cross(Lh)).normalized()
    return H, F, Lh, D


def _ring_frame(T, D):
    N = (D - T * D.dot(T)).normalized()
    return N, T.cross(N)


def _bone_weights(sp, bones, lead=None):
    w = {}
    for b, name in enumerate(bones):
        x = max(0.0, 1.0 - abs(sp - (b + 0.5)) / 0.9)
        if x > 0:
            w[name] = x ** 1.5
    if lead:
        x = max(0.0, 1.0 - sp / 0.6)
        if x > 0:
            w[lead] = w.get(lead, 0.0) + x
    t = sum(w.values()) or 1.0
    return {k: v / t for k, v in w.items()}


PER_SPAN = 3  # Catmull-Rom samples per finger segment


def _verts_by_bone(body):
    gi = {g.index: g.name for g in body.vertex_groups}
    mw = body.matrix_world
    out = {}
    for v in body.data.vertices:
        if v.groups:
            g = max(v.groups, key=lambda e: e.weight)
            out.setdefault(gi.get(g.group), []).append(mw @ v.co)
    return out


def _section(pts, p, T, half=0.0065):
    """Centre offset and radius of the mesh cross-section around p (plane normal T)."""
    ws = []
    for v in pts:
        d = v - p
        a = d.dot(T)
        if abs(a) < half:
            w = d - T * a
            if w.length < 0.03:
                ws.append(w)
    if len(ws) < 4:
        return None
    c = sum(ws, Vector()) / len(ws)
    return c, max((w - c).length for w in ws)


def gloves(rig, body, mat, name="Gloves", pad=0.0038, block=0.006, cuff_pad=0.0, web=False):
    """pad: finger padding; block: back-of-hand block padding; web=True adds the wicket-keeper's thumb web."""
    vb = _verts_by_bone(body)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    weights = {}  # BMVert -> {bone: w}

    def quad(vs, uvs, flip=False):
        if flip:  # (D, Lh) rings turn the other way on the right hand
            vs, uvs = vs[::-1], uvs[::-1]
        f = bm.faces.new(vs)
        for l, uv in zip(f.loops, uvs):
            l[uvl].uv = uv
        return f

    def get(n):
        return bone_world(rig, n)

    for s in "lr":
        H, F, Lh, D = hand_frame(get, s)
        # ---------------- fingers + thumb
        chains = []
        for fg in FINGERS:
            b = [f"{fg}_0{k}_{s}" for k in (1, 2, 3)]
            p0 = get(b[0])
            d0 = (bone_world(rig, b[0], "tail") - p0).normalized()
            p3 = bone_world(rig, b[2], "tail")
            d3 = (p3 - get(b[2])).normalized()
            pts = [p0 - d0 * 0.007, bone_world(rig, b[0], "tail"), bone_world(rig, b[1], "tail"), p3 + d3 * 0.008]
            chains.append((pts, b, RADII[fg], 3))
        tb = [f"thumb_0{k}_{s}" for k in (1, 2, 3)]
        t0, t1 = get(tb[0]), bone_world(rig, tb[0], "tail")
        t3 = bone_world(rig, tb[2], "tail")
        d3 = (t3 - get(tb[2])).normalized()
        chains.append(([t0.lerp(t1, 0.25), t1, bone_world(rig, tb[1], "tail"), t3 + d3 * 0.009], tb, RADII["thumb"], 2))

        sides = 8
        for pts, bones, rb, n_rolls in chains:
            fpts = [q for b in bones for q in vb.get(b, [])]
            path = catmull(pts, PER_SPAN)
            n = len(path)
            # tip: just past the farthest finger vertex along the last segment
            Tl = (path[-1] - path[-2]).normalized()
            far = max(((q - path[-2]).dot(Tl) for q in fpts), default=0.0)
            path[-1] = path[-2] + Tl * (far + 0.004)
            secs = []
            for i, p in enumerate(path):
                T = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
                secs.append(_section(fpts, p, T))
            # fill stations without enough vertices from their neighbours
            last = (Vector(), rb)
            for i in range(n):
                if secs[i] is None:
                    secs[i] = last
                last = secs[i]
            rings = []
            for i, p in enumerate(path):
                t = i / (n - 1)
                T = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
                N, B = _ring_frame(T, D)
                c, rf = secs[i]
                c = c - T * c.dot(T)
                tipf = math.sqrt(max(0.0, 1.0 - 0.85 * smoothstep(0.82, 1.0, t) ** 2))
                roll = abs(math.sin(math.pi * n_rolls * min(1.0, t / 0.9))) ** 0.6
                ring = []
                for k in range(sides):
                    a = TAU * k / sides
                    dors = max(0.0, math.cos(a))
                    r = (rf + pad) * tipf * (1.0 + 0.22 * dors * (roll - 0.4)) * (1.0 + 0.06 * max(0.0, -math.cos(a)))
                    v = bm.verts.new(p + c + (N * math.cos(a) + B * math.sin(a)) * r)
                    weights[v] = _bone_weights(i / PER_SPAN, bones, lead=f"hand_{s}")
                    ring.append(v)
                rings.append(ring)
            for i in range(n - 1):
                for k in range(sides):
                    k1 = (k + 1) % sides
                    quad([rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]],
                         [(0.5 * k / sides, i / (n - 1)), (0.5 * (k + 1) / sides, i / (n - 1)),
                          (0.5 * (k + 1) / sides, (i + 1) / (n - 1)), (0.5 * k / sides, (i + 1) / (n - 1))])
            T = (path[-1] - path[-2]).normalized()
            tip = bm.verts.new(path[-1] + secs[-1][0] + T * (secs[-1][1] + pad) * 0.35)
            weights[tip] = _bone_weights(3.0, bones)
            for k in range(sides):
                k1 = (k + 1) % sides
                quad([rings[-1][k], rings[-1][k1], tip], [(0.5 * k / sides, 0.99), (0.5 * (k + 1) / sides, 0.99), (0.25, 1.0)])

        # ---------------- padded back-of-hand / palm block, fitted to the hand mesh
        K = get(f"middle_01_{s}")
        span = (K - H).length
        hpts = vb.get(f"hand_{s}", [])
        rings = []
        ts = (0.02, 0.28, 0.55, 0.8, 1.0, 1.06)
        prev = None
        for ri, t in enumerate(ts):
            c0 = H + F * (span * t)
            sel = [(q - c0) for q in hpts if abs((q - c0).dot(F)) < 0.014]
            if len(sel) >= 6:
                ls = [w.dot(Lh) for w in sel]
                ds = [w.dot(D) for w in sel]
                lo_l, hi_l, lo_d, hi_d = min(ls), max(ls), min(ds), max(ds)
                prev = (lo_l, hi_l, lo_d, hi_d)
            elif prev:
                lo_l, hi_l, lo_d, hi_d = prev
            else:
                lo_l, hi_l, lo_d, hi_d = -0.035, 0.035, -0.015, 0.015
            lo_l -= block; hi_l += block; lo_d -= block * 0.67; hi_d += block * 1.5
            c = c0 + Lh * ((lo_l + hi_l) * 0.5) + D * ((lo_d + hi_d) * 0.5)
            hw, hd = (hi_l - lo_l) * 0.5, (hi_d - lo_d) * 0.5
            if t > 1.0:
                hw *= 0.92
                hd *= 0.85
            ring = []
            for k in range(12):
                a = TAU * k / 12
                ca, sa = math.cos(a), math.sin(a)
                cx = math.copysign(abs(sa) ** (2 / 3), sa)  # rounded-rectangle section (superellipse n=3)
                cy = math.copysign(abs(ca) ** (2 / 3), ca)
                v = bm.verts.new(c + D * (cy * hd) + Lh * (cx * hw))
                weights[v] = {f"hand_{s}": 1.0}
                ring.append(v)
            rings.append(ring)
        for i in range(len(ts) - 1):
            for k in range(12):
                k1 = (k + 1) % 12
                quad([rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]],
                     [(0.5 + 0.25 * k / 12, i / 5), (0.5 + 0.25 * (k + 1) / 12, i / 5),
                      (0.5 + 0.25 * (k + 1) / 12, (i + 1) / 5), (0.5 + 0.25 * k / 12, (i + 1) / 5)], s == "r")
        cap = bm.verts.new(sum((v.co for v in rings[-1]), Vector()) / 12 + F * 0.006)
        weights[cap] = {f"hand_{s}": 1.0}
        for k in range(12):
            k1 = (k + 1) % 12
            quad([rings[-1][k], rings[-1][k1], cap], [(0.6, 0.98), (0.62, 0.98), (0.61, 1.0)], s == "r")

        # ---------------- wrist cuff
        A = (H - get(f"lowerarm_{s}")).normalized()
        Lc = (Lh - A * Lh.dot(A)).normalized()
        Dc = (D - A * D.dot(A) - Lc * D.dot(Lc)).normalized()
        wpts = vb.get(f"lowerarm_{s}", []) + vb.get(f"hand_{s}", [])
        wsel = [q - H for q in wpts if abs((q - H).dot(A)) < 0.02]
        wr_d = max((abs(w.dot(Dc)) for w in wsel), default=0.025)
        wr_l = max((abs(w.dot(Lc)) for w in wsel), default=0.03)
        cp = cuff_pad
        cuff = [(-0.075 - 2 * cp, wr_d + 0.012 + cp, wr_l + 0.013 + cp, {f"lowerarm_{s}": 1.0}),
                (-0.050 - cp, wr_d + 0.010 + cp, wr_l + 0.011 + cp, {f"lowerarm_{s}": 0.85, f"hand_{s}": 0.15}),
                (-0.016, wr_d + 0.009 + cp, wr_l + 0.010 + cp, {f"lowerarm_{s}": 0.45, f"hand_{s}": 0.55}),
                (0.014, wr_d + 0.007 + cp * 0.6, wr_l + 0.008 + cp * 0.6, {f"hand_{s}": 1.0})]
        rings = []
        for off, hd, hw, w in cuff:
            c = H + A * off if off < 0 else H + F * off
            ring = []
            for k in range(12):
                a = TAU * k / 12
                v = bm.verts.new(c + Dc * (math.cos(a) * hd) + Lc * (math.sin(a) * hw))
                weights[v] = dict(w)
                ring.append(v)
            rings.append(ring)
        for i in range(len(cuff) - 1):
            for k in range(12):
                k1 = (k + 1) % 12
                quad([rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]],
                     [(0.75 + 0.25 * k / 12, i / 3), (0.75 + 0.25 * (k + 1) / 12, i / 3),
                      (0.75 + 0.25 * (k + 1) / 12, (i + 1) / 3), (0.75 + 0.25 * k / 12, (i + 1) / 3)], s == "r")

        if web:
            _web(bm, uvl, weights, rig, s, H, D, pad)

    bm.normal_update()
    vlist = list(bm.verts)
    wlist = [weights.get(v, {}) for v in vlist]
    obj = new_mesh_object(name, bm)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    groups = {}
    for i, w in enumerate(wlist):
        for bn, wt in w.items():
            if wt <= 0:
                continue
            g = groups.get(bn) or obj.vertex_groups.new(name=bn)
            groups[bn] = g
            g.add([i], wt, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    obj.parent = rig
    return obj


def _web(bm, uvl, weights, rig, s, H, D, pad):
    """Wicket-keeper's web: a padded double-layer membrane from the thumb's inner edge to the index finger's,
    skinned half to the thumb chain and half to the index chain so it stretches as the hand opens."""
    get = lambda n, w="head": bone_world(rig, n, w)
    thumb = [get(f"thumb_01_{s}", "tail"), get(f"thumb_02_{s}", "tail"), get(f"thumb_03_{s}", "tail")]
    index = [get(f"index_01_{s}"), get(f"index_01_{s}", "tail"), get(f"index_02_{s}", "tail")]
    rt, ri = RADII["thumb"] + pad, RADII["index"] + pad
    n_web = (index[1] - thumb[0]).cross(thumb[2] - thumb[0]).normalized()
    if n_web.dot(D) < 0:
        n_web = -n_web
    K = 4
    layers = []
    for side in (1, -1):
        row_a, row_b = [], []
        for k in range(K + 1):
            t = k / K
            pt = thumb[0].lerp(thumb[1], min(1.0, 2 * t)) if t <= 0.5 else thumb[1].lerp(thumb[2], 2 * t - 1)
            pi = index[0].lerp(index[1], min(1.0, 2 * t)) if t <= 0.5 else index[1].lerp(index[2], 2 * t - 1)
            towards = (pi - pt).normalized()
            a = pt + towards * (rt * 0.7) + n_web * (0.0022 * side)
            b = pi - towards * (ri * 0.7) + n_web * (0.0022 * side)
            sag = (a + b) * 0.5 - H
            mid_drop = sag.normalized() * -0.004 * math.sin(math.pi * t)
            va, vb = bm.verts.new(a), bm.verts.new(b)
            vm = bm.verts.new((a + b) * 0.5 + mid_drop)
            wt = {f"thumb_01_{s}": 1 - t, f"thumb_02_{s}": t}
            wi = {f"index_01_{s}": 1 - t, f"index_02_{s}": t}
            weights[va], weights[vb] = wt, wi
            weights[vm] = {**{k2: v2 * 0.5 for k2, v2 in wt.items()}, **{k2: v2 * 0.5 for k2, v2 in wi.items()}}
            row_a.append((va, vm, vb))
        layers.append(row_a)
    for li, rows in enumerate(layers):
        for k in range(K):
            for c0 in range(2):
                vs = [rows[k][c0], rows[k][c0 + 1], rows[k + 1][c0 + 1], rows[k + 1][c0]]
                if li:
                    vs = vs[::-1]
                f = bm.faces.new(vs)
                for l in f.loops:
                    l[uvl].uv = (0.47, 0.97)
    # free edge: join the two layers along the far (tip) end
    top, bot = layers[0][K], layers[1][K]
    for c0 in range(2):
        f = bm.faces.new([top[c0 + 1], top[c0], bot[c0], bot[c0 + 1]])
        for l in f.loops:
            l[uvl].uv = (0.47, 0.97)
