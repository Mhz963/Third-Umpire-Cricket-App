"""Stadium bowl module: one 360/32 degree slice of a two-tier stand with a cantilever roof. The game instances it
32 times around the ground. Built in polar form around the stadium centre (Blender Z up, the module centred on
the +X axis). Every surface is swept from a 2D (r, h) profile across the module's arc.

Objects (materials):
  stand_shell   concrete, aisle steps, roof underside/top, fascia  (lightmap UV "lm", AO baked by bake_module)
  stand_seats   seat-back strips (alpha-tested), vertex-colour AO
Row data for the crowd/seat placement is written to stands.json by the build script."""
import bpy, bmesh, math
from mathutils import Vector
from .common import new_mesh_object

N_MODULES = 32
DELTA = 2 * math.pi / N_MODULES
SEAT_W = 0.5

# --- profile ----------------------------------------------------------------------------------------------------
FRONT_R = 86.0
LOWER = dict(r0=86.3, h0=1.8, depth=0.80, rise0=0.33, rise_k=0.007, rows=22)
UPPER = dict(r0=100.8, h0=16.0, depth=0.85, rise0=0.50, rise_k=0.010, rows=20)
AISLE_HALF = 0.6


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


def build_module():
    """Returns (shell, seats, outer, data)."""
    half = DELTA / 2
    full = _span(-half, half, 6)
    sh = Builder("stand_shell", ["concrete", "aisle", "roof", "fascia", "dark", "steel"], lightmap=True)
    ou = Builder("stand_outer", ["concrete", "roof", "fascia"])
    st = Builder("stand_seats", ["seatbacks.mask"])
    data = {"modules": N_MODULES, "delta": DELTA, "seat_w": SEAT_W, "aisle_half": AISLE_HALF, "rows": []}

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
                sh.sweep(tread, phis, "concrete", tile=4.0)
                sh.sweep(riser, phis, "concrete", tile=4.0, v0=0.25)
            # aisle: two steps per row, painted nosings (u across the aisle, v over the row's tread+riser)
            sh.sweep(tread, mid, "aisle", u_mode="span", v_span=(0.0, 0.62))
            sh.sweep(riser, mid, "aisle", u_mode="span", v_span=(0.62, 1.0))
            # seat backs: a vertical strip 0.62 m back on the tread, 0.5 m tall
            for phis in (left, right):
                rr = r + 0.60
                st.sweep([(rr, h), (rr, h + 0.50)], phis, "seatbacks.mask", tile=4.0, v_span=(0.0, 1.0))
            data["rows"].append({"tier": tier_id, "r": r, "h": h, "depth": t["depth"], "aisle": a})
        return r_end, h_end

    # pitch-side wall with a parapet in front of the first row
    sh.sweep([(FRONT_R, 0.0), (FRONT_R, LOWER["h0"] + 0.55), (LOWER["r0"], LOWER["h0"] + 0.55), (LOWER["r0"], LOWER["h0"])],
             full, "concrete", tile=4.0)
    r1, h1 = tier(LOWER, 0)
    # concourse at the back of the lower tier, its back wall (dark openings) and the soffit above
    conc_r = 107.0
    sh.sweep([(r1, h1), (conc_r, h1)], full, "concrete", tile=4.0)
    sh.sweep([(conc_r, h1), (conc_r, 14.6)], full, "dark", tile=4.0)
    sh.sweep([(conc_r, 14.6), (UPPER["r0"] - 0.3, 14.0)], full, "concrete", tile=4.0)
    # upper tier fascia (the LED ribbon is mounted on it at runtime) and its parapet
    sh.sweep([(UPPER["r0"] - 0.3, 14.0), (UPPER["r0"] - 0.3, UPPER["h0"] + 0.6), (UPPER["r0"], UPPER["h0"] + 0.6),
              (UPPER["r0"], UPPER["h0"])], full, "fascia", tile=4.0)
    r2, h2 = tier(UPPER, 1)
    back_r = r2 + 1.7
    sh.sweep([(r2, h2), (back_r, h2)], full, "concrete", tile=4.0)
    roof_back_h = 34.5
    sh.sweep([(back_r, h2), (back_r, roof_back_h)], full, "dark", tile=4.0)
    # outer wall closing the bowl (seen only from the air)
    out_r = back_r + 1.5
    ou.sweep([(out_r, roof_back_h), (out_r, 0.0)], full, "concrete", tile=6.0)
    # cantilever roof: underside, leading-edge fascia, top
    lead_r, lead_h = 94.0, 36.6
    sh.sweep([(back_r, roof_back_h), (lead_r, lead_h)], full, "roof", tile=6.0)
    sh.sweep([(lead_r, lead_h), (lead_r, lead_h + 1.1)], full, "fascia", tile=4.0, v0=0.5)
    ou.sweep([(lead_r, lead_h + 1.1), (out_r + 0.6, roof_back_h + 1.6)], full, "roof", tile=6.0, v0=0.3)
    ou.sweep([(out_r + 0.6, roof_back_h + 1.6), (out_r + 0.6, roof_back_h - 0.4), (out_r, roof_back_h - 0.4)],
             full, "fascia", tile=4.0)
    # cantilever trusses under the roof: two per module, tapering towards the leading edge
    for phi in (-half / 2, half / 2):
        w = 0.25
        c, s = math.cos(phi), math.sin(phi)
        tang = Vector((-s, c, 0))

        def under(r):  # roof underside height at radius r
            t = (back_r - r) / (back_r - lead_r)
            return roof_back_h + (lead_h - roof_back_h) * t

        rb, rf = back_r, lead_r + 0.6
        db, df = 1.7, 0.3
        b0 = _pt(rb, phi, under(rb) - db)
        f0 = _pt(rf, phi, under(rf) - df)
        b1 = _pt(rb, phi, under(rb))
        f1 = _pt(rf, phi, under(rf))
        sh.box([b0 - tang * w, f0 - tang * w, f0 + tang * w, b0 + tang * w,
                b1 - tang * w, f1 - tang * w, f1 + tang * w, b1 + tang * w], "steel")
    shell = sh.finish()
    seats = st.finish()
    outer = ou.finish()
    data["roof"] = {"lead_r": lead_r, "lead_h": lead_h, "back_r": back_r, "back_h": roof_back_h, "out_r": out_r}
    data["fascia"] = {"r": UPPER["r0"] - 0.3, "h0": 14.0, "h1": UPPER["h0"] + 0.6}
    data["front"] = {"r": FRONT_R, "h": LOWER["h0"] + 0.55}
    return shell, seats, outer, data
