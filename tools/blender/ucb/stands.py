"""Stadium stand modules: one 360/32 degree slice of a tiered stand, instanced round the ground by the game. Built in
polar form around the stadium centre (Blender Z up, the module centred on the +X axis); every surface is swept from a
2D (r, h) profile across the module's arc. build_stand(spec, tag) builds any of the venues' stands from a spec (tiers,
the links between them, the back wall and a roof: cantilever, tents, sails or none); see venues.py.

Objects (materials carry the stand's tag, "concrete@bowl2", so each stand bakes its own lightmap):
  shell__<tag>  concrete, aisle steps, roof undersides, fascias (lightmap UV "lm", AO baked by build_stadium.py)
  seats__<tag>  seat-back strips (alpha-tested), vertex-colour AO
  outer__<tag>  outer walls and roof tops (seen from the air only)"""
import bpy, bmesh, math
from mathutils import Vector
from .common import new_mesh_object

N_MODULES = 32
DELTA = 2 * math.pi / N_MODULES
SEAT_W = 0.5
AISLE_HALF = 0.6
SHELL_MATS = ["concrete", "aisle", "roof", "fascia", "dark", "steel", "glass", "canopy"]
OUTER_MATS = ["concrete", "roof", "fascia", "canopy"]


def rows(t):
    out = []
    r, h = t["r0"], t["h0"]
    for i in range(t["rows"]):
        rise = t["rise0"] + t["rise_k"] * i
        out.append((r, h, rise))
        r += t["depth"]
        h += rise
    return out, r, h


def _pt(r, phi, h):
    return Vector((r * math.cos(phi), r * math.sin(phi), h))


class Builder:
    def __init__(self, name, mats, lightmap=False):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.lm = self.bm.loops.layers.uv.new("lm") if lightmap else None
        self.islands = []  # (W, H, [(loop, (u_m, v_m)), ...]) in metres
        self.name = name
        self.mats = mats  # list of material names, index = material slot

    def sweep(self, prof, phis, mat, tile=4.0, u_mode="arc", v_span=None, v0=0.0):
        """Quads between consecutive profile points across angles phis. Visible side: walking along the profile
        with phi increasing, the face normal is (d_profile x d_phi). UV: u = arc length / tile (or 0..1 across the
        span when u_mode='span'), v = profile length / tile (or v_span = (v_start, v_end) per segment)."""
        m = self.mats.index(mat)
        s = [0.0]
        for a, b in zip(prof, prof[1:]):
            s.append(s[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        grid = [[self.bm.verts.new(_pt(r, ph, h)) for ph in phis] for r, h in prof]
        r_max = max(r for r, _ in prof)
        W = r_max * (phis[-1] - phis[0])
        isl = []
        for i in range(len(prof) - 1):
            for j in range(len(phis) - 1):
                vs = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
                f = self.bm.faces.new(vs)
                f.material_index = m
                uvs = []
                for (ii, jj) in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                    r = prof[ii][0]
                    if u_mode == "arc":
                        u = r * phis[jj] / tile
                    else:
                        u = (phis[jj] - phis[0]) / (phis[-1] - phis[0])
                    if v_span is not None:
                        v = v_span[0] + (v_span[1] - v_span[0]) * (s[ii] - s[i]) / max(1e-6, s[i + 1] - s[i])
                    else:
                        v = v0 + s[ii] / tile
                    uvs.append((u, v))
                for l, uv in zip(f.loops, uvs):
                    l[self.uv].uv = uv
                if self.lm is not None:
                    for l, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                        isl.append((l, ((phis[jj] - phis[0]) / (phis[-1] - phis[0]) * W, s[ii])))
        if self.lm is not None:
            self.islands.append((W, s[-1], isl))
        return grid

    def box(self, corners, mat, tile=2.0):
        """Closed box from 8 corners (bottom 4 then top 4, counter-clockwise seen from above)."""
        m = self.mats.index(mat)
        v = [self.bm.verts.new(c) for c in corners]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        new = []
        for fi in faces:
            f = self.bm.faces.new([v[k] for k in fi])
            f.material_index = m
            new.append(f)
            for l in f.loops:
                co = l.vert.co
                l[self.uv].uv = ((co.x + co.y) / tile, co.z / tile)
        bmesh.ops.recalc_face_normals(self.bm, faces=new)
        if self.lm is not None:  # small steel parts share one tiny island (constant AO)
            self.islands.append((0.3, 0.3, [(l, (0.15, 0.15)) for f in new for l in f.loops]))

    def extrude(self, prof, ys, mat, tile=4.0, v0=0.0, vtile=None):
        """Like sweep, but straight: profile points (x, z) extruded along Y through ys (for buildings and straight
        terraces). Visible side: walking along the profile with y increasing, the normal is (d_profile x +Y)."""
        m = self.mats.index(mat)
        s = [0.0]
        for a, b in zip(prof, prof[1:]):
            s.append(s[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        grid = [[self.bm.verts.new((x, y, z)) for y in ys] for x, z in prof]
        W = ys[-1] - ys[0]
        isl = []
        for i in range(len(prof) - 1):
            for j in range(len(ys) - 1):
                f = self.bm.faces.new([grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]])
                f.material_index = m
                for l, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    l[self.uv].uv = (ys[jj] / tile, v0 + s[ii] / (vtile or tile))
                    if self.lm is not None:
                        isl.append((l, (ys[jj] - ys[0], s[ii])))
        if self.lm is not None:
            self.islands.append((W, s[-1], isl))
        return grid

    def surface(self, pts, mat, uv=None, flip=False):
        """Quad grid through pts[i][j] (a list of rows of Vectors). UVs from uv(i, j) or by arc length (6 m tile);
        the lightmap island is the grid unrolled by its mean row/column lengths."""
        m = self.mats.index(mat)
        ni, nj = len(pts), len(pts[0])
        vs = [[self.bm.verts.new(p) for p in row] for row in pts]
        si = [0.0]
        for i in range(1, ni):
            si.append(si[-1] + sum((pts[i][j] - pts[i - 1][j]).length for j in range(nj)) / nj)
        sj = [0.0]
        for j in range(1, nj):
            sj.append(sj[-1] + sum((pts[i][j] - pts[i][j - 1]).length for i in range(ni)) / ni)
        isl = []
        for i in range(ni - 1):
            for j in range(nj - 1):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if flip:
                    q = q[::-1]
                f = self.bm.faces.new([vs[a][b] for a, b in q])
                f.material_index = m
                for l, (a, b) in zip(f.loops, q):
                    l[self.uv].uv = uv(a, b) if uv else (sj[b] / 6.0, si[a] / 6.0)
                    if self.lm is not None:
                        isl.append((l, (sj[b], si[a])))
        if self.lm is not None:
            self.islands.append((sj[-1], si[-1], isl))
        return vs

    def beam(self, a, b, w, mat, up=Vector((0, 0, 1))):
        """A square steel member from a to b (w wide)."""
        d = (b - a).normalized()
        x = d.cross(up)
        if x.length < 1e-4:
            x = d.cross(Vector((1, 0, 0)))
        x = x.normalized() * (w / 2)
        y = d.cross(x).normalized() * (w / 2)
        c = [a - x - y, a + x - y, a + x + y, a - x + y]
        self.box(c + [p + (b - a) for p in c], mat)

    def pack_lightmap(self, pad_px=3, size=1024):
        """Shelf-pack the islands (uniform texel density) into the unit square."""
        isl = sorted(self.islands, key=lambda t: -t[1])
        area = sum(w * h for w, h, _ in isl)
        side = math.sqrt(area) * 1.12
        for _ in range(40):
            pad = pad_px * side / size
            x = y = shelf = 0.0
            places = []
            for w, h, loops in isl:
                if x + w + pad > side and x > 0:
                    y += shelf + pad
                    x = shelf = 0.0
                places.append((x + pad, y + pad))
                x += w + pad
                shelf = max(shelf, h)
            if y + shelf + 2 * pad <= side:
                break
            side *= 1.04
        k = 1.0 / side
        for (w, h, loops), (x0, y0) in zip(isl, places):
            for l, (um, vm) in loops:
                l[self.lm].uv = ((x0 + um) * k, (y0 + vm) * k)
        print(f"lightmap {self.name}: {len(isl)} islands, {area:.0f} m2, {size / side:.1f} px/m")

    def finish(self, sharp_deg=35):
        if self.lm is not None:
            self.pack_lightmap()
        ob = new_mesh_object(self.name, self.bm)
        for n in self.mats:
            ob.data.materials.append(bpy.data.materials[n])
        for p in ob.data.polygons:
            p.use_smooth = False
        return ob


def _span(a, b, n):
    return [a + (b - a) * k / n for k in range(n + 1)]


def build_stand(spec, tag):
    """One module of a tiered stand from a spec (see venues.py). Returns (shell, seats, outer, data): data has the
    seat rows (polar, for the crowd), the fascias that carry an LED ribbon, the front wall and the roof outline."""
    half = DELTA / 2
    full = _span(-half, half, 6)
    M = lambda n: f"{n}@{tag}"
    sh = Builder(f"shell__{tag}", [M(n) for n in SHELL_MATS], lightmap=True)
    ou = Builder(f"outer__{tag}", [M(n) for n in OUTER_MATS])
    st = Builder(f"seats__{tag}", ["seatbacks.mask"])
    data = {"rows": [], "fascias": []}
    if spec.get("kind") == "block":
        return _block(spec, tag, sh, ou, st, full, data)

    def tier(t, tier_id):
        rs, r_end, h_end = rows(t)
        a = AISLE_HALF / (t["r0"] + t["depth"] * t["rows"] / 2)
        left = _span(-half, -a, 3)
        right = _span(a, half, 3)
        mid = [-a, a]
        for i, (r, h, rise) in enumerate(rs):
            tread = [(r, h), (r + t["depth"], h)]
            riser = [(r + t["depth"], h), (r + t["depth"], h + rise)]
            for phis in (left, right):
                sh.sweep(tread, phis, M("concrete"), tile=4.0)
                sh.sweep(riser, phis, M("concrete"), tile=4.0, v0=0.25)
            # aisle: two steps per row, painted nosings (u across the aisle, v over the row's tread+riser)
            sh.sweep(tread, mid, M("aisle"), u_mode="span", v_span=(0.0, 0.62))
            sh.sweep(riser, mid, M("aisle"), u_mode="span", v_span=(0.62, 1.0))
            # seat backs: a vertical strip 0.6 m back on the tread, 0.5 m tall
            for phis in (left, right):
                rr = r + 0.60
                st.sweep([(rr, h), (rr, h + 0.50)], phis, "seatbacks.mask", tile=4.0, v_span=(0.0, 1.0))
            data["rows"].append({"tier": tier_id, "r": r, "h": h, "depth": t["depth"], "aisle": a})
        return r_end, h_end

    tiers = spec["tiers"]
    t0 = tiers[0]
    front_r = spec.get("front_r", 86.0)
    # pitch-side wall with a parapet in front of the first row
    sh.sweep([(front_r, 0.0), (front_r, t0["h0"] + 0.55), (t0["r0"], t0["h0"] + 0.55), (t0["r0"], t0["h0"])],
             full, M("concrete"), tile=4.0)
    r_end, h_end = tier(t0, 0)
    for i, (nxt, link) in enumerate(zip(tiers[1:], spec.get("links", []))):
        # walkway behind the tier, then a back wall (concourse openings, or the glass fronts of boxes), a soffit
        # under the next tier and that tier's fascia (the LED ribbon is mounted on it at runtime) with its parapet
        sh.sweep([(r_end, h_end), (link["r"], h_end)], full, M("concrete"), tile=4.0)
        sh.sweep([(link["r"], h_end), (link["r"], link["top"])], full, M("glass" if link["kind"] == "boxes" else "dark"),
                 tile=4.0)
        fr = nxt["r0"] - 0.3
        sh.sweep([(link["r"], link["top"]), (fr, link["soffit"])], full, M("concrete"), tile=4.0)
        sh.sweep([(fr, link["soffit"]), (fr, nxt["h0"] + 0.6), (nxt["r0"], nxt["h0"] + 0.6), (nxt["r0"], nxt["h0"])],
                 full, M("fascia"), tile=4.0)
        if spec.get("ribbon"):
            data["fascias"].append({"r": fr, "h0": link["soffit"], "h1": nxt["h0"] + 0.6})
        r_end, h_end = tier(nxt, i + 1)
    back = spec["back"]
    back_r = r_end + back["walk"]
    sh.sweep([(r_end, h_end), (back_r, h_end)], full, M("concrete"), tile=4.0)
    top = back["top"] if back.get("top") else h_end + back.get("parapet", 1.1)
    sh.sweep([(back_r, h_end), (back_r, top)], full, M(back.get("mat") or ("dark" if spec.get("roof") else "concrete")),
             tile=4.0)
    out_r = back_r + back["outer"]
    roof = spec.get("roof")
    if not roof:
        # parapet cap and the outer wall
        ou.sweep([(back_r, top), (out_r, top)], full, M("concrete"), tile=4.0)
        ou.sweep([(out_r, top), (out_r, 0.0)], full, M("concrete"), tile=6.0)
        data["roof"] = {"lead_r": back_r, "lead_h": top, "back_r": back_r, "back_h": top, "out_r": out_r, "top": top}
    else:
        ou.sweep([(out_r, top), (out_r, 0.0)], full, M("concrete"), tile=6.0)
        kind = roof["kind"]
        if kind == "cantilever":
            data["roof"] = _cantilever(sh, ou, full, half, M, roof, back_r, top, out_r)
        elif kind == "tents":
            ou.sweep([(back_r, top), (out_r, top)], full, M("concrete"), tile=4.0)
            data["roof"] = _tents(sh, half, M, roof, back_r, top, out_r)
        elif kind == "sail":
            ou.sweep([(back_r, top), (out_r, top)], full, M("concrete"), tile=4.0)
            data["roof"] = _sail(sh, half, M, roof, back_r, top, out_r)
        else:
            raise ValueError(kind)
    shell = sh.finish()
    seats = st.finish()
    outer = ou.finish()
    data["front"] = {"r": front_r, "h": t0["h0"] + 0.55}
    return shell, seats, outer, data


def _cantilever(sh, ou, full, half, M, roof, back_r, back_h, out_r):
    """Cantilever roof from the back wall: underside, leading-edge fascia, top (outer), trusses under it."""
    lead_r, lead_h = roof["lead_r"], roof["lead_h"]
    mat = M(roof.get("mat", "roof"))
    thick = roof.get("thick", 1.1)
    sh.sweep([(back_r, back_h), (lead_r, lead_h)], full, mat, tile=6.0)
    sh.sweep([(lead_r, lead_h), (lead_r, lead_h + thick)], full, M("fascia"), tile=4.0, v0=0.5)
    top_mat = M("canopy") if roof.get("mat") == "canopy" else M("roof")
    ou.sweep([(lead_r, lead_h + thick), (out_r + 0.6, back_h + 1.6)], full, top_mat, tile=6.0, v0=0.3)
    ou.sweep([(out_r + 0.6, back_h + 1.6), (out_r + 0.6, back_h - 0.4), (out_r, back_h - 0.4)], full, M("fascia"),
             tile=4.0)
    for phi in (-half / 2, half / 2):
        w = roof.get("truss_w", 0.25)
        c, s = math.cos(phi), math.sin(phi)
        tang = Vector((-s, c, 0))

        def under(r):
            t = (back_r - r) / (back_r - lead_r)
            return back_h + (lead_h - back_h) * t

        rb, rf = back_r, lead_r + 0.6
        db, df = roof.get("truss_d", 1.7), 0.3
        b0 = _pt(rb, phi, under(rb) - db)
        f0 = _pt(rf, phi, under(rf) - df)
        b1 = _pt(rb, phi, under(rb))
        f1 = _pt(rf, phi, under(rf))
        sh.box([b0 - tang * w, f0 - tang * w, f0 + tang * w, b0 + tang * w,
                b1 - tang * w, f1 - tang * w, f1 + tang * w, b1 + tang * w], M("steel"))
    top_r = 0.5 * (lead_r + out_r)
    return {"lead_r": lead_r, "lead_h": lead_h, "back_r": back_r, "back_h": back_h, "out_r": out_r,
            "top": lead_h + thick, "top_at": [[lead_r, lead_h + thick], [out_r + 0.6, back_h + 1.6]]}


def _tents(sh, half, M, roof, back_r, back_h, out_r):
    """A row of white membrane tents over the upper tier (n per module): each rises from a rectangular frame (front
    edge scalloped between its corners) to a crown ring hung from a mast behind the stand."""
    n = roof.get("n", 2)
    fr, fh = roof["front_r"], roof["front_h"]
    peak, mast_h = roof["peak"], roof["mast"]
    br, bh = back_r, back_h
    w = 2 * half / n
    NU, NV = 14, 12
    for k in range(n):
        p0 = -half + k * w
        pc = p0 + w / 2
        pts = []
        for i in range(NV + 1):
            v = -1.0 + 2.0 * i / NV            # -1 at the front edge, +1 at the back
            row = []
            for j in range(NU + 1):
                u = -1.0 + 2.0 * j / NU        # across the tent
                vv = v if v > -1.0 else -1.0 + 0.16 * (1 - u * u)   # scalloped front edge
                vv = max(vv, -1.0 + 0.16 * (1 - u * u))
                r = fr + (br - fr) * (vv + 1) / 2
                edge = fh + (bh - fh) * (vv + 1) / 2
                d = min(1.0, (abs(u) ** 2.6 + abs(vv) ** 2.6) ** (1 / 2.6))
                d = max(d, 0.07)
                h = edge + (peak - edge) * ((1.0 - d) / 0.93) ** 2.0
                row.append(_pt(r, pc + u * w / 2 * 0.985, h))
            pts.append(row)
        sh.surface(pts, M("canopy"), uv=lambda a, b: (b / NU * 1.6, a / NV * 1.6))
        # crown ring, mast behind the stand and the cable from the mast head to the crown
        crown = _pt(0.5 * (fr + br), pc, peak + 0.3)
        sh.beam(crown - Vector((0, 0, 0.6)), crown + Vector((0, 0, 0.4)), 0.9, M("steel"))
        mast_foot = _pt(br + 0.6, pc, bh - 2.0)
        mast_top = _pt(br + 0.6, pc, mast_h)
        sh.beam(mast_foot, mast_top, 0.45, M("steel"))
        sh.beam(mast_top, crown + Vector((0, 0, 0.4)), 0.08, M("steel"))
        sh.beam(mast_top, _pt(out_r + 1.5, pc, bh), 0.07, M("steel"))  # back stay
        # front frame between the tents' corners
        sh.beam(_pt(fr, p0 + 0.02, fh), _pt(fr, p0 + w - 0.02, fh), 0.22, M("steel"))
    return {"lead_r": fr, "lead_h": fh, "back_r": br, "back_h": bh, "out_r": out_r, "top": peak,
            "top_at": [[fr, fh], [out_r, bh]]}


def _sail(sh, half, M, roof, back_r, back_h, out_r):
    """One hypar shade sail per module (corners alternately high and low), held by a mast at the module's edge with a
    boom out to the front corners."""
    fr = roof["front_r"]
    h_fl, h_fr = roof["h_lo"], roof["h_hi"]
    h_bl, h_br = roof["back_hi"], roof["back_lo"]
    br = back_r - 0.3
    inset = 0.25 / br
    p0, p1 = -half + inset, half - inset
    NU, NV = 10, 8
    pts = []
    for i in range(NV + 1):
        v = i / NV                       # 0 front, 1 back
        row = []
        for j in range(NU + 1):
            u = j / NU                   # 0 at phi0, 1 at phi1
            h = (1 - v) * ((1 - u) * h_fl + u * h_fr) + v * ((1 - u) * h_bl + u * h_br)
            h -= roof.get("sag", 0.35) * math.sin(math.pi * u) * math.sin(math.pi * v)
            # the edges curve in a little (catenary edge cables)
            r = fr + (br - fr) * v
            row.append(_pt(r, p0 + (p1 - p0) * u, h))
        pts.append(row)
    sh.surface(pts, M("canopy"), uv=lambda a, b: (b / NU * 2.0, a / NV * 2.0))
    # mast at the module's -edge, boom to the front corners (the next module's sail hangs from its own mast)
    mast_foot = _pt(back_r + 0.4, -half, back_h - 2.0)
    mast_top = _pt(back_r + 0.4, -half, roof["mast"])
    sh.beam(mast_foot, mast_top, 0.5, M("steel"))
    boom_root = _pt(back_r + 0.4, -half, max(h_bl, h_br) + 0.5)
    tip_hi = _pt(fr, -half, max(h_fl, h_fr) + 0.3)
    tip_lo = _pt(fr, -half, min(h_fl, h_fr) - 0.2)
    sh.beam(boom_root, tip_hi, 0.32, M("steel"))
    sh.beam(tip_hi, tip_lo, 0.18, M("steel"))
    sh.beam(mast_top, tip_hi, 0.07, M("steel"))
    sh.beam(mast_top, _pt(out_r + 1.2, -half, back_h - 1.0), 0.07, M("steel"))
    return {"lead_r": fr, "lead_h": min(h_fl, h_fr), "back_r": back_r, "back_h": back_h, "out_r": out_r,
            "top": roof["mast"], "top_at": [[fr, max(h_fl, h_fr)], [out_r, back_h]]}


def _block(spec, tag, sh, ou, st, full, data):
    """A low building filling a corner (a big screen stands on it) or the space under a raised building: front wall
    with a dark band of openings, a white fascia, flat roof, outer wall."""
    M = lambda n: f"{n}@{tag}"
    r0, r1, h = spec["r0"], spec["r1"], spec["h"]
    sh.sweep([(r0, 0.0), (r0, 1.2)], full, M("concrete"), tile=4.0)
    sh.sweep([(r0, 1.2), (r0, h - 2.4)], full, M("dark"), tile=4.0)
    sh.sweep([(r0, h - 2.4), (r0, h)], full, M("fascia"), tile=4.0)
    sh.sweep([(r0, h), (r1, h)], full, M("concrete"), tile=4.0)
    ou.sweep([(r1, h), (r1, 0.0)], full, M("concrete"), tile=6.0)
    shell = sh.finish()
    st.bm.free()
    seats = None  # no seats in a block
    outer = ou.finish()
    data["front"] = {"r": r0, "h": h}
    data["roof"] = {"lead_r": r0, "lead_h": h, "back_r": r1, "back_h": h, "out_r": r1, "top": h}
    return shell, seats, outer, data
