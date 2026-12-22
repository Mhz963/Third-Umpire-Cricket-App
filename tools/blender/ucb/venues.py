"""The grounds: which stand goes in each of the 32 module slots round the ground, the special buildings, floodlights,
screens and the analytic roof shadow. The game reads all of it from stadium/<venue>/stands.json.

  home     City Oval: the two-tier bowl with a continuous cantilever roof (the original ground)
  mcg      a vast three-tier bowl with corporate boxes, a high roof and six very tall light towers (bouncy pitch)
  lords    low two-tier stands, white tent canopies along one side, a Victorian pavilion behind the bowler's end and a
           white media centre pod raised high behind the batter (bouncy, seaming pitch)
  sharjah  a small, single-tier desert ground in sand-coloured concrete, shade sails on two sides, a members' pavilion
           and four tall light towers (slow, low pitch)

The real grounds are only evoked, not copied: every shape here is built from these numbers.

Piece geometry is built in the ground's frame at angle 0 (centred on +X, its front facing the middle, -X) and turned
to its angle by the game; module slot k sits at angle k * 360/32 (k = 8 is behind the batter, -Z in the game;
k = 24 behind the bowler, +Z)."""
import math
import bmesh
from mathutils import Vector
from . import stands as SD

DEG = math.pi / 180

# --- stand specs (radii and heights in metres) -------------------------------------------------------------------
BOWL2 = dict(  # the original City Oval module
    tiers=[dict(r0=86.3, h0=1.8, depth=0.80, rise0=0.33, rise_k=0.007, rows=22),
           dict(r0=100.8, h0=16.0, depth=0.85, rise0=0.50, rise_k=0.010, rows=20)],
    links=[dict(kind="concourse", r=107.0, top=14.6, soffit=14.0)],
    back=dict(walk=1.7, top=34.5, outer=1.5),
    roof=dict(kind="cantilever", lead_r=94.0, lead_h=36.6),
    ribbon=True)

BOWL3 = dict(  # three tiers, boxes under the top tier, a high roof
    tiers=[dict(r0=86.3, h0=1.6, depth=0.80, rise0=0.30, rise_k=0.006, rows=26),
           dict(r0=104.5, h0=17.0, depth=0.85, rise0=0.46, rise_k=0.010, rows=14),
           dict(r0=113.5, h0=30.0, depth=0.85, rise0=0.56, rise_k=0.012, rows=20)],
    links=[dict(kind="concourse", r=110.0, top=15.6, soffit=15.0),
           dict(kind="boxes", r=118.6, top=28.4, soffit=28.0)],
    back=dict(walk=1.7, top=50.0, outer=1.5),
    roof=dict(kind="cantilever", lead_r=102.0, lead_h=53.0, truss_d=2.2),
    ribbon=True)

TENT2 = dict(  # two tiers under a row of membrane tents
    tiers=[dict(r0=86.3, h0=1.2, depth=0.80, rise0=0.30, rise_k=0.006, rows=16),
           dict(r0=97.6, h0=10.4, depth=0.85, rise0=0.42, rise_k=0.010, rows=12)],
    links=[dict(kind="concourse", r=101.4, top=9.5, soffit=9.0)],
    back=dict(walk=1.5, top=18.4, outer=1.4),
    roof=dict(kind="tents", n=2, front_r=95.0, front_h=19.0, peak=26.0, mast=30.5))

FLAT2 = dict(  # two tiers under a flat white cantilever canopy
    tiers=[dict(r0=86.3, h0=1.2, depth=0.80, rise0=0.30, rise_k=0.006, rows=17),
           dict(r0=98.4, h0=11.6, depth=0.85, rise0=0.44, rise_k=0.010, rows=13)],
    links=[dict(kind="concourse", r=102.2, top=10.2, soffit=9.8)],
    back=dict(walk=1.6, top=21.5, outer=1.4),
    roof=dict(kind="cantilever", lead_r=93.0, lead_h=22.9, mat="canopy", thick=0.7, truss_d=1.2, truss_w=0.18))

LOW1 = dict(  # one open tier
    tiers=[dict(r0=86.3, h0=1.2, depth=0.80, rise0=0.32, rise_k=0.008, rows=16)],
    back=dict(walk=1.4, parapet=1.1, outer=0.4))

SAIL1 = dict(  # one tier under hypar shade sails
    tiers=[dict(r0=86.3, h0=1.2, depth=0.80, rise0=0.34, rise_k=0.008, rows=20)],
    back=dict(walk=1.6, top=11.6, outer=1.4, mat="concrete"),
    roof=dict(kind="sail", front_r=90.5, h_lo=11.8, h_hi=14.4, back_lo=14.6, back_hi=17.8, mast=21.5, sag=0.45))

OPEN1 = dict(
    tiers=[dict(r0=86.3, h0=1.2, depth=0.80, rise0=0.34, rise_k=0.008, rows=16)],
    back=dict(walk=1.4, parapet=1.1, outer=0.4))

BLOCK = dict(kind="block", r0=88.0, r1=104.0, h=9.0)


def _slots(spec):
    """'tag' * n strings -> 32 slots (None = empty: a piece stands there)."""
    out = []
    for tag, n in spec:
        out += [tag] * n
    assert len(out) == SD.N_MODULES, len(out)
    return out


VENUES = {
    "home": dict(
        name="City Oval",
        stands={"bowl2": BOWL2},
        slots=["bowl2"] * 32,
        pieces=[],
        materials=dict(concrete="concrete_a.jpg"),
        seat_colours=["#1d4fa8", "#1a479c", "#2456b5", "#1d4fa8", "#1a479c", "#1d4fa8", "#2456b5", "#1a479c"],
        sight=dict(kind="drape"),
        shadow=dict(r=94.0, h=37.7, out=120.0, slope=2.1 / 25.5),
        pylons=dict(style="lattice", h=74, head=[15, 9], r=132, at=[45, 135, 225, 315, 0, 180]),
        screens=[dict(a=135, r=108, base=36.4, lift=7.5), dict(a=45, r=108, base=36.4, lift=7.5)],
        backdrop=None, crowd=1.0),
    "mcg": dict(
        name="MCG",
        stands={"bowl3": BOWL3},
        slots=["bowl3"] * 32,
        pieces=[],
        materials=dict(concrete="concrete_a.jpg"),
        seat_colours=["#2a3a78", "#263570", "#2f4082", "#2a3a78", "#8c1d2b", "#2a3a78", "#263570", "#2f4082"],
        sight=dict(kind="drape"),
        shadow=dict(r=102.0, h=54.1, out=134.0, slope=3.0 / 30.2),
        pylons=dict(style="lattice", h=92, head=[17, 10], r=142, at=[0, 55, 125, 180, 235, 305]),
        screens=[dict(a=135, r=116, base=53.2, lift=7.5), dict(a=45, r=116, base=53.2, lift=7.5)],
        backdrop=None, crowd=0.78),
    "lords": dict(
        name="Lord's",
        stands={"tent2": TENT2, "flat2": FLAT2, "low1": LOW1, "block": BLOCK},
        # k: 0-2 tents | 3 flat | 4 block (screen) | 5-6 flat | 7 low | 8 block (under the media centre) | 9 low |
        # 10-11 tents | 12 block (screen) | 13 tents | 14-21 flat | 22 low | 23-25 pavilion | 26 low | 27-28 flat | 29-31 tents
        slots=_slots([("tent2", 3), ("flat2", 1), ("block", 1), ("flat2", 2), ("low1", 1), ("block", 1),
                      ("low1", 1), ("tent2", 2), ("block", 1), ("tent2", 1), ("flat2", 8), ("low1", 1),
                      (None, 3), ("low1", 1), ("flat2", 2), ("tent2", 3)]),
        pieces=[dict(name="pavilion", angle=270.0), dict(name="media", angle=90.0)],
        materials=dict(concrete="concrete_a.jpg"),
        seat_colours=["#2a5a40", "#24503a", "#2f6446", "#2a5a40"],
        sight=dict(kind="board", r=83.6, h=7.5),
        shadow=dict(r=95.0, h=23.0, out=113.0, slope=0.0),
        pylons=dict(style="mast", h=48, head=[10, 5], r=119, at=[25, 65, 115, 155, 205, 335]),
        screens=[dict(a=135, r=97, base=9.0, lift=7.0), dict(a=45, r=97, base=9.0, lift=7.0)],
        backdrop=dict(kind="trees", r=150, h=26), crowd=1.0),
    "sharjah": dict(
        name="Sharjah",
        stands={"sail1": SAIL1, "open1": OPEN1, "block": BLOCK},
        # k: 0-3 sails | 4 block (screen) | 5-11 open | 12 block (screen) | 13-14 open | 15-17 pavilion | 18-22 sails |
        # 23-27 open | 28-31 sails
        slots=_slots([("sail1", 4), ("block", 1), ("open1", 7), ("block", 1), ("open1", 2), (None, 3),
                      ("sail1", 5), ("open1", 5), ("sail1", 4)]),
        pieces=[dict(name="shpav", angle=180.0)],
        materials=dict(concrete="concrete_sand.jpg"),
        seat_colours=["#2b7fb8", "#2470a3", "#2b7fb8", "#d9dde2"],
        sight=dict(kind="board", r=83.6, h=7.0),
        shadow=dict(r=93.0, h=15.8, out=106.0, slope=0.0),
        pylons=dict(style="lattice", h=62, head=[13, 8], r=118, at=[45, 135, 225, 315]),
        screens=[dict(a=135, r=97, base=9.0, lift=7.0), dict(a=45, r=97, base=9.0, lift=7.0)],
        backdrop=dict(kind="desert", r=160, h=26), crowd=0.9),
}


# --- pieces ---------------------------------------------------------------------------------------------------------
def _face(b, ps, mat, uvs, want):
    """One polygon through ps (Vectors) facing `want` (flipped if needed), with UVs."""
    n = (ps[1] - ps[0]).cross(ps[2] - ps[0])
    if n.dot(want) < 0:
        ps, uvs = ps[::-1], uvs[::-1]
    vs = [b.bm.verts.new(p) for p in ps]
    f = b.bm.faces.new(vs)
    f.material_index = b.mats.index(mat)
    for l, uv in zip(f.loops, uvs):
        l[b.uv].uv = uv
    return f


def _prism(b, x0, x1, y0, y1, z0, z1, mats, front_uv=None, tile=1.35, skip=()):
    """Axis-aligned block. mats: dict face -> material ('front' is the -X face, towards the middle). front_uv(y, z)
    maps the front face (default: tile metres). Faces in skip are left out."""
    X = lambda: None
    P = lambda x, y, z: Vector((x, y, z))
    fuv = front_uv or (lambda y, z: (y / tile, z / tile))
    if "front" not in skip:
        _face(b, [P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1)], mats["front"],
              [fuv(y0, z0), fuv(y1, z0), fuv(y1, z1), fuv(y0, z1)], Vector((-1, 0, 0)))
    if "back" not in skip:
        _face(b, [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], mats["back"],
              [(y0 / tile, z0 / tile), (y1 / tile, z0 / tile), (y1 / tile, z1 / tile), (y0 / tile, z1 / tile)],
              Vector((1, 0, 0)))
    for y, want, key in ((y0, Vector((0, -1, 0)), "side"), (y1, Vector((0, 1, 0)), "side")):
        if key in skip:
            continue
        _face(b, [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)], mats["side"],
              [(x0 / tile, z0 / tile), (x1 / tile, z0 / tile), (x1 / tile, z1 / tile), (x0 / tile, z1 / tile)], want)
    if "top" not in skip:
        _face(b, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], mats["top"],
              [(x0 / 4, y0 / 4), (x1 / 4, y0 / 4), (x1 / 4, y1 / 4), (x0 / 4, y1 / 4)], Vector((0, 0, 1)))


def _terraces(b, st, M, x0, n, depth, h0, rise, ys, lines, aisles=()):
    """Straight stepped seating along Y from x0: front wall, n rows (concrete treads/risers, seat-back strips),
    returns the back edge (x, h). lines gets the seat rows for the crowd (piece-local, Blender axes)."""
    b.extrude([(x0 - 0.4, 0.0), (x0 - 0.4, h0 + 0.55), (x0, h0 + 0.55), (x0, h0)], ys, M("concrete"))
    x, h = x0, h0
    y0, y1 = ys[0], ys[-1]
    gaps = sorted(aisles)
    for i in range(n):
        b.extrude([(x, h), (x + depth, h)], ys, M("concrete"))
        b.extrude([(x + depth, h), (x + depth, h + rise)], ys, M("concrete"), v0=0.25)
        # seat backs between the aisles
        cuts = [y0] + [c for g in gaps for c in (g - 0.6, g + 0.6)] + [y1]
        for a, c in zip(cuts[::2], cuts[1::2]):
            seg = [a + (c - a) * k / 4 for k in range(5)]
            st.extrude([(x + 0.6, h), (x + 0.6, h + 0.5)], seg, "seatbacks.mask", tile=4.0, vtile=0.5)
            lines.append({"x": x + 0.6 - 0.18, "h": h, "y0": a + 0.3, "y1": c - 0.3})
        x += depth
        h += rise
    return x, h


def pavilion(tag="pavilion"):
    """A Victorian members' pavilion: terraces of members' seats in front, a three-storey red-brick block with stone
    dressings and arched windows, a long balcony, a slate hipped roof and a tower at each end."""
    M = lambda n: f"{n}@{tag}"
    b = SD.Builder(f"piece__{tag}", [M(n) for n in ("concrete", "brick", "bay", "stone", "slate", "white", "glass", "dark")])
    st = SD.Builder(f"seats__{tag}", ["seatbacks.mask"])
    lines = []
    ys = [-26.0 + 52.0 * k / 8 for k in range(9)]
    xe, he = _terraces(b, st, M, 87.0, 11, 0.8, 1.0, 0.42, ys, lines, aisles=(-13.0, 0.0, 13.0))
    # walkway at the top of the terraces, to the building's front
    fx = xe + 0.9
    b.extrude([(xe, he), (fx, he)], ys, M("concrete"))
    bx1 = fx + 20.0
    bay = lambda y, z: (y / 4.0, z / 18.0)
    wall = {"front": M("bay"), "back": M("brick"), "side": M("brick"), "top": M("stone")}
    _prism(b, fx, bx1, -24.0, 24.0, 0.0, 18.0, wall, front_uv=bay)
    # stone cornice just below the parapet line and a band at the balcony
    _prism(b, fx - 0.5, fx, -24.2, 24.2, 15.4, 16.2, {k: M("stone") for k in ("front", "back", "side", "top")})
    # the long balcony at the second floor, on white columns, with a white railing
    _prism(b, fx - 2.4, fx, -17.0, 17.0, 10.7, 11.0, {k: M("white") for k in ("front", "back", "side", "top")})
    _prism(b, fx - 2.4, fx - 2.34, -17.0, 17.0, 11.0, 12.05, {k: M("white") for k in ("front", "back", "side", "top")})
    for y in (-16.6, -10.0, -3.4, 3.4, 10.0, 16.6):
        _prism(b, fx - 2.2, fx - 1.9, y - 0.15, y + 0.15, he, 10.7, {k: M("white") for k in ("front", "back", "side", "top")},
               skip=("top",))
    # hipped slate roof over the block
    rx0, rx1, rz0, rz1 = fx + 0.8, bx1 - 0.8, 17.6, 23.0
    rmid = 0.5 * (rx0 + rx1)
    R = lambda x, y, z: Vector((x, y, z))
    _face(b, [R(rx0, -23.2, rz0), R(rx0, 23.2, rz0), R(rmid, 17.0, rz1), R(rmid, -17.0, rz1)], M("slate"),
          [(0, 0), (6, 0), (5, 1.5), (1, 1.5)], Vector((-1, 0, 1)))
    _face(b, [R(rx1, -23.2, rz0), R(rx1, 23.2, rz0), R(rmid, 17.0, rz1), R(rmid, -17.0, rz1)], M("slate"),
          [(0, 0), (6, 0), (5, 1.5), (1, 1.5)], Vector((1, 0, 1)))
    for sgn in (-1, 1):
        _face(b, [R(rx0, sgn * 23.2, rz0), R(rx1, sgn * 23.2, rz0), R(rmid, sgn * 17.0, rz1)], M("slate"),
              [(0, 0), (2.5, 0), (1.25, 1.2)], Vector((0, sgn, 1)))
    # towers at the ends: brick with the window bay on their field side, stone cornice, slate pyramid and a finial
    for sgn in (-1, 1):
        y0, y1 = sorted((sgn * 24.0, sgn * 32.0))
        tx0, tx1 = fx - 1.0, fx + 8.0
        _prism(b, tx0, tx1, y0, y1, 0.0, 22.0, {"front": M("bay"), "back": M("brick"), "side": M("brick"), "top": M("stone")},
               front_uv=lambda y, z: (y / 4.0, z / 18.0))
        _prism(b, tx0 - 0.4, tx1 + 0.4, y0 - 0.4, y1 + 0.4, 21.2, 22.4, {k: M("stone") for k in ("front", "back", "side", "top")})
        cx, cy = 0.5 * (tx0 + tx1), 0.5 * (y0 + y1)
        apex = R(cx, cy, 28.5)
        c = [R(tx0 - 0.3, y0 - 0.3, 22.4), R(tx1 + 0.3, y0 - 0.3, 22.4), R(tx1 + 0.3, y1 + 0.3, 22.4), R(tx0 - 0.3, y1 + 0.3, 22.4)]
        for i in range(4):
            p, q = c[i], c[(i + 1) % 4]
            mid = (p + q) * 0.5
            out = Vector((mid.x - cx, mid.y - cy, 0)).normalized() + Vector((0, 0, 1.0))
            _face(b, [p, q, apex], M("slate"), [(0, 0), (2, 0), (1, 1.6)], out)
        _prism(b, cx - 0.15, cx + 0.15, cy - 0.15, cy + 0.15, 28.4, 30.2, {k: M("stone") for k in ("front", "back", "side", "top")})
    obj = b.finish()
    seats = st.finish()
    return [obj, seats], {"lines": lines}


def media_centre(tag="media"):
    """A white, seamless aluminium pod raised high on two concrete cores, a sloping glass front facing the field."""
    M = lambda n: f"{n}@{tag}"
    b = SD.Builder(f"piece__{tag}", [M(n) for n in ("white", "glass", "concrete", "dark")])
    cx, cz, ax_, az_ = 108.0, 22.4, 9.5, 7.2
    L = 19.0
    NS, NT = 26, 40
    pex = 2.6
    sec = []
    for i in range(NS + 1):
        y = -L + 2 * L * i / NS
        k = (1.0 - abs(y / L) ** 3.2) ** (1 / 3.2)
        row = []
        for j in range(NT):
            t = 2 * math.pi * j / NT
            c, s = math.cos(t), math.sin(t)
            x = math.copysign(abs(c) ** (2 / pex), c) * ax_
            z = math.copysign(abs(s) ** (2 / pex), s) * az_
            if c < 0:  # the front narrows to a glazed nose, a little below the middle
                z = z * (1.0 - 0.42 * (-c) ** 1.6) - 1.2 * (-c) ** 2
            row.append(Vector((cx + x * max(k, 0.02), y * (0.96 + 0.04 * k), cz + z * max(k, 0.02))))
        sec.append(row)
    for i in range(NS):
        for j in range(NT):
            j1 = (j + 1) % NT
            t = 2 * math.pi * (j + 0.5) / NT
            glass = math.cos(t) < -0.80
            vs = [sec[i][j], sec[i + 1][j], sec[i + 1][j1], sec[i][j1]]
            mid = sum(vs, Vector()) / 4
            want = mid - Vector((cx, mid.y, cz))
            _face(b, vs, M("glass" if glass else "white"),
                  [(i / 4, j / 8), ((i + 1) / 4, j / 8), ((i + 1) / 4, (j + 1) / 8), (i / 4, (j + 1) / 8)], want)
    # two concrete cores under the pod (stairs and lifts), a dark glazed lobby band at their foot
    for yc in (-10.5, 10.5):
        _prism(b, 105.0, 111.5, yc - 3.0, yc + 3.0, 0.0, 17.6, {k: M("concrete") for k in ("front", "back", "side", "top")},
               tile=4.0, skip=("top",))
    obj = b.finish()
    return [obj], {"lines": []}


def sharjah_pavilion(tag="shpav"):
    """A desert members' pavilion: terraces in front, a sand-stone block with two bands of glazed hospitality boxes,
    stair cores at the ends and a thin white roof canopy floating over it all."""
    M = lambda n: f"{n}@{tag}"
    b = SD.Builder(f"piece__{tag}", [M(n) for n in ("concrete", "glass", "white", "dark", "steel")])
    st = SD.Builder(f"seats__{tag}", ["seatbacks.mask"])
    lines = []
    ys = [-25.0 + 50.0 * k / 8 for k in range(9)]
    xe, he = _terraces(b, st, M, 87.0, 9, 0.8, 1.0, 0.40, ys, lines, aisles=(-12.5, 0.0, 12.5))
    fx = xe + 0.8
    b.extrude([(xe, he), (fx, he)], ys, M("concrete"))
    sand = {k: M("concrete") for k in ("front", "back", "side", "top")}
    bx1 = fx + 15.0
    # ground floor (dark openings), then two glazed box levels set back behind sand-stone slab edges
    _prism(b, fx, bx1, -22.0, 22.0, 0.0, 4.6, {"front": M("dark"), "back": M("concrete"), "side": M("concrete"), "top": M("concrete")})
    for z0, z1 in ((4.6, 9.0), (9.6, 14.0)):
        _prism(b, fx + 0.9, bx1, -22.0, 22.0, z0, z1, {"front": M("glass"), "back": M("concrete"), "side": M("concrete"), "top": M("concrete")},
               skip=("top",))
        _prism(b, fx - 0.4, bx1, -22.4, 22.4, z1, z1 + 0.6, sand)
    _prism(b, fx, bx1, -22.0, 22.0, 14.6, 16.0, sand)
    for sgn in (-1, 1):  # stair cores
        y0, y1 = sorted((sgn * 22.0, sgn * 27.5))
        _prism(b, fx - 0.5, fx + 9.0, y0, y1, 0.0, 19.0, sand)
    # floating white canopy on slim columns, its front edge lifted
    R = lambda x, y, z: Vector((x, y, z))
    x0, x1 = fx - 5.5, bx1 + 1.0
    _face(b, [R(x0, -29.0, 19.6), R(x1, -29.0, 18.2), R(x1, 29.0, 18.2), R(x0, 29.0, 19.6)], M("white"),
          [(0, 0), (5, 0), (5, 14), (0, 14)], Vector((0, 0, 1)))
    _face(b, [R(x0, -29.0, 19.25), R(x1, -29.0, 17.85), R(x1, 29.0, 17.85), R(x0, 29.0, 19.25)], M("white"),
          [(0, 0), (5, 0), (5, 14), (0, 14)], Vector((0, 0, -1)))
    _face(b, [R(x0, -29.0, 19.25), R(x0, 29.0, 19.25), R(x0, 29.0, 19.6), R(x0, -29.0, 19.6)], M("white"),
          [(0, 0), (14, 0), (14, 0.1), (0, 0.1)], Vector((-1, 0, 0)))
    for y in (-27.5, -9.0, 9.0, 27.5):
        b.beam(R(fx - 0.2, y, 16.0), R(fx - 0.2, y, 19.3), 0.3, M("steel"))
    obj = b.finish()
    seats = st.finish()
    return [obj, seats], {"lines": lines}


PIECES = {"pavilion": pavilion, "media": media_centre, "shpav": sharjah_pavilion}
