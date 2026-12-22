"""Stadium structure textures (system Python: numpy + Pillow). All original.

concrete_a.jpg  512^2 tileable, 4 m (UVs from tools/blender/ucb/stands.py, tile=4)
aisle_a.jpg     256^2, u across the aisle (0..1), v over one row: tread 0..0.62 (two steps), riser 0.62..1
roof_a.jpg      512^2 tileable, 6 m: metal deck underside, corrugations along v, purlins across
seatback_a.png  512 x 64 RGBA, 8 seats over 4 m (greyscale; tinted per section at runtime), alpha = seat shape
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "art", "tex")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)


def fbm(n, cells, octaves=5, seed=0):
    r = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        c = cells * 2 ** o
        lat = r.random((c + 1, c + 1)).astype(np.float32)
        lat[-1, :] = lat[0, :]
        lat[:, -1] = lat[:, 0]
        img = Image.fromarray(lat).resize((n + n // c, n + n // c), Image.BICUBIC)
        out += amp * (np.asarray(img, np.float32)[:n, :n] - 0.5)
        tot += amp
        amp *= 0.5
    return out / tot


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def save(a, name, q=92):
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    img.save(os.path.join(OUT, name), quality=q) if name.endswith(".jpg") else img.save(os.path.join(OUT, name))


def concrete(n=512):
    base = 158 + 30 * fbm(n, 4, 5, 1) + 10 * fbm(n, 32, 2, 2)
    # vertical rain streaks and formwork panel joints every 1 m (8 per 4 m tile... use 4)
    streak = np.asarray(Image.fromarray((rng.random((8, 96)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC),
                        np.float32) / 255
    base -= 10 * smooth(0.55, 0.9, streak)
    x = (np.arange(n) + 0.5) / n
    joints = np.exp(-((np.minimum(x % 0.25, 0.25 - x % 0.25)) / 0.0025) ** 2)
    base -= 22 * joints[None, :] * 0.6
    base -= 14 * joints[:, None] * 0.4
    pores = rng.random((n, n)) > 0.996
    base[pores] -= 40
    a = np.dstack([base * 1.0, base * 0.99, base * 0.96])
    save(a, "concrete_a.jpg")


def aisle(n=256):
    u = (np.arange(n) + 0.5) / n
    v = 1.0 - (np.arange(n) + 0.5) / n
    U, V = np.meshgrid(u, v)
    c = 150 + 18 * fbm(n, 4, 4, 5)
    tread = V < 0.62
    # two steps on the tread: the rear half is a step up (lit slightly differently), nosing stripes
    c = np.where(tread & (V > 0.31), c * 1.06, c)
    c = np.where(~tread, c * 0.82, c)
    a = np.dstack([c, c, c * 0.97])
    nosing = ((V < 0.035) | (np.abs(V - 0.31) < 0.018)) & (np.abs(U - 0.5) < 0.46)
    a[nosing] = [205, 165, 30]
    # handrail post shadow down the middle
    a *= (1 - 0.25 * np.exp(-((U - 0.5) / 0.015) ** 2))[..., None]
    save(a, "aisle_a.jpg")


def roof(n=512):
    x = (np.arange(n) + 0.5) / n
    U, V = np.meshgrid(x, 1 - x)
    c = 170 + 10 * fbm(n, 4, 3, 7)
    corr = 0.5 + 0.5 * np.cos(U * 2 * np.pi * 30)          # trapezoidal deck ribs along the profile (v)
    c *= 0.86 + 0.14 * smooth(0.2, 0.8, corr)
    purl = np.exp(-((np.minimum(V % 0.25, 0.25 - V % 0.25)) / 0.01) ** 2)  # purlins every 1.5 m
    c *= 1 - 0.45 * purl
    a = np.dstack([c * 0.98, c, c * 1.02])
    save(a, "roof_a.jpg")


def seatbacks(w=512, h=64, seats=8):
    S = 4
    W, H = w * S, h * S
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    sw = W / seats
    for k in range(seats):
        x0 = k * sw + sw * 0.07
        x1 = (k + 1) * sw - sw * 0.07
        # backrest: rounded top, slightly narrower at the top
        top = H * 0.02
        d.rounded_rectangle([x0, top, x1, H * 0.80], radius=sw * 0.16, fill=(225, 225, 225, 255))
        # seat pan front edge (below the backrest), darker underside
        d.rectangle([x0 + sw * 0.02, H * 0.80, x1 - sw * 0.02, H * 0.92], fill=(120, 120, 120, 255))
        # leg
        d.rectangle([x0 + sw * 0.40, H * 0.92, x0 + sw * 0.46, H], fill=(60, 60, 60, 255))
    a = np.asarray(img.resize((w, h), Image.LANCZOS)).astype(np.float32)
    # shading: vertical gradient on the backrest, moulded lip
    v = np.linspace(0, 1, h)[:, None]
    shade = 0.82 + 0.25 * (1 - v) - 0.2 * smooth(0.7, 0.8, v)
    a[..., :3] *= shade[..., None]
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, "seatback_a.png"))


def concrete_sand(n=512):
    """Sharjah: the same cast concrete in a warm desert render (sandstone tint, paler, dustier)."""
    a = np.asarray(Image.open(os.path.join(OUT, "concrete_a.jpg")), np.float32)
    lum = a.mean(axis=2, keepdims=True)
    tint = np.array([1.13, 1.0, 0.80], np.float32)
    dust = 8 * fbm(n, 6, 4, 31)[..., None]
    save(np.clip(lum * tint * 1.04 + dust, 0, 255), "concrete_sand.jpg")


def fabric(n=512):
    """White PVC/PTFE membrane, 6 m tile: welded panel seams along v every 1.5 m, faint soiling, slight sheen bands."""
    x = (np.arange(n) + 0.5) / n
    U, V = np.meshgrid(x, 1 - x)
    c = 236 + 7 * fbm(n, 4, 4, 21)
    seam = np.exp(-((np.minimum(U % 0.25, 0.25 - U % 0.25)) / 0.005) ** 2)
    c = c - 20 * seam
    c = c - 6 * smooth(0.6, 1.0, fbm(n, 3, 3, 22) + 0.5)
    a = np.dstack([c * 0.995, c * 0.993, c * 0.982])
    save(a, "fabric_a.jpg")


def _bricks(w, h, bw, bh, mortar, seed, base=(150, 70, 52)):
    """Stretcher-bond brickwork, w x h px, bricks bw x bh px (incl. mortar), every brick a little different."""
    r = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    row = (y // bh).astype(int)
    xo = x + (row % 2) * (bw / 2)
    col = (xo // bw).astype(int)
    fx = xo - col * bw
    fy = y - row * bh
    joint = (fx < mortar) | (fy < mortar)
    ids = (row * 997 + col * 131) % 4096
    var = r.random(4096).astype(np.float32)
    var2 = r.random(4096).astype(np.float32)
    k = 0.80 + 0.36 * var[ids]
    a = np.stack([base[0] * k * (0.95 + 0.1 * var2[ids]), base[1] * k, base[2] * k * (0.9 + 0.2 * var2[ids])], -1)
    a += 10 * fbm(max(w, h), 16, 3, seed + 1)[:h, :w, None]
    a[joint] = (176, 168, 152)
    a[joint] += 8 * fbm(max(w, h), 32, 2, seed + 2)[:h, :w][joint][:, None]
    return a


def brick(n=512):
    """Victorian red brick, 1.35 m tile: 6 bricks across (225 mm with the joint), 18 courses (75 mm)."""
    bw = n / 6
    bh = n / 18
    save(_bricks(n, n, bw, bh, 3.5, 41), "brick_a.jpg")


def pavilion_bay(w=256, h=1152):
    """One 4 m bay of a Victorian pavilion front, 18 m tall (64 px/m), bottom to top: stone base with a doorway, a
    band, the first floor's tall arched window, a band, the second floor's window under a segmental arch, the
    cornice and a balustraded parapet. u across the bay, v up the front."""
    pm = h / 18.0
    a = _bricks(w, h, 0.225 * pm, 0.075 * pm, 2.0, 43)
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    Y = lambda z: h - z * pm  # metres above the ground -> pixel row
    stone = (214, 198, 166)
    stone_d = (182, 166, 136)
    glass = (34, 42, 52)
    frame = (236, 234, 226)
    cx = w / 2
    # ground floor: rusticated stone, a dark doorway
    d.rectangle([0, Y(6.0), w, h], fill=stone)
    for z in np.arange(0.0, 6.0, 0.5):
        d.line([0, Y(z), w, Y(z)], fill=stone_d, width=2)
    d.rectangle([cx - 0.75 * pm, Y(3.4), cx + 0.75 * pm, h], fill=(26, 24, 22))
    # string courses
    for z0, z1 in ((6.0, 6.45), (11.0, 11.4), (15.4, 16.2)):
        d.rectangle([0, Y(z1), w, Y(z0)], fill=stone)
        d.line([0, Y(z1), w, Y(z1)], fill=stone_d, width=2)
    # first floor: tall round-arched window with a stone surround and keystone
    x0, x1, z0, z1 = cx - 0.95 * pm, cx + 0.95 * pm, 6.8, 9.9
    d.rectangle([x0 - 0.22 * pm, Y(z1), x1 + 0.22 * pm, Y(z0 - 0.15)], fill=stone)
    d.ellipse([x0 - 0.22 * pm, Y(z1 + 1.17), x1 + 0.22 * pm, Y(z1 - 1.17)], fill=stone)
    d.rectangle([x0, Y(z1), x1, Y(z0)], fill=glass)
    d.ellipse([x0, Y(z1 + 0.95), x1, Y(z1 - 0.95)], fill=glass)
    d.rectangle([cx - 0.16 * pm, Y(z1 + 1.25), cx + 0.16 * pm, Y(z1 + 0.85)], fill=stone_d)
    for xx in (cx,):
        d.line([xx, Y(z1 + 0.95), xx, Y(z0)], fill=frame, width=3)
    for zz in (7.8, 8.9, z1):
        d.line([x0, Y(zz), x1, Y(zz)], fill=frame, width=3)
    # second floor: window under a segmental arch
    x0, x1, z0, z1 = cx - 0.8 * pm, cx + 0.8 * pm, 11.9, 14.5
    d.rectangle([x0 - 0.18 * pm, Y(z1 + 0.35), x1 + 0.18 * pm, Y(z0 - 0.12)], fill=stone)
    d.rectangle([x0, Y(z1), x1, Y(z0)], fill=glass)
    d.chord([x0 - 0.18 * pm, Y(z1 + 0.7), x1 + 0.18 * pm, Y(z1 - 0.2)], 180, 360, fill=stone)
    d.line([cx, Y(z1), cx, Y(z0)], fill=frame, width=3)
    d.line([x0, Y(13.2), x1, Y(13.2)], fill=frame, width=3)
    # parapet balusters above the cornice
    d.rectangle([0, Y(18.0), w, Y(17.6)], fill=stone)
    for k in range(8):
        bx = (k + 0.5) * w / 8
        d.rectangle([bx - 0.12 * pm, Y(17.6), bx + 0.12 * pm, Y(16.2)], fill=stone)
    out = np.asarray(img, np.float32)
    out *= (0.94 + 0.06 * fbm(h, 8, 3, 44)[:h, :w])[..., None]
    save(out, "pavilion_bay.jpg")


if __name__ == "__main__":
    concrete()
    aisle()
    roof()
    concrete_sand()
    fabric()
    brick()
    pavilion_bay()
    seatbacks()
    print("stadium textures written to", os.path.abspath(OUT))
