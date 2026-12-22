"""Stump wrap texture (system Python: numpy + Pillow). All original; the advertising space reads AVAILABLE FOR
PROMOTION until it is sold (put the sponsor's name here and rebuild the props).

Layout matches tools/blender/ucb/stumps.py: u runs around the stump (u = 0.75 faces the bowler, Blender -Y),
v runs up the stump (v = 0 at ground, v = 1 at the top, 71.1 cm). RGBA: RGB = colour, A = accent mask
(recoloured at runtime to the tournament colour)."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "art", "tex")
FONT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "preview", "public", "fonts",
                    "SairaCondensed-ExtraBold.ttf")
W, H = 256, 1024
rng = np.random.default_rng(3)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def vertical_text(text, w, h, size):
    """White text on transparent, reading bottom-to-top, fitted to h (along v) x w (across u)."""
    font = ImageFont.truetype(FONT, size)
    box = font.getbbox(text)
    tw, th = box[2] - box[0], box[3] - box[1]
    img = Image.new("L", (tw + 8, th + 8), 0)
    ImageDraw.Draw(img).text((4 - box[0], 4 - box[1]), text, font=font, fill=255)
    img = img.rotate(90, expand=True)  # counter-clockwise: reads bottom to top
    s = min(w / img.width, h / img.height)
    return img.resize((max(1, int(img.width * s)), max(1, int(img.height * s))), Image.LANCZOS)


def main():
    u = (np.arange(W) + 0.5) / W
    v = 1.0 - (np.arange(H) + 0.5) / H
    U, V = np.meshgrid(u, v)
    rgb = np.ones((H, W, 3), np.float32) * 0.93
    # moulded plastic: faint vertical seams and long streaks
    rgb *= (1 - 0.025 * np.exp(-((U - 0.5) / 0.004) ** 2) - 0.025 * np.exp(-(U / 0.004) ** 2))[..., None]
    streak = np.asarray(Image.fromarray((rng.random((8, 64)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC),
                        np.float32) / 255
    rgb *= (0.985 + 0.03 * streak)[..., None]
    acc = np.zeros((H, W), np.float32)
    # branded panels front (u 0.75) and back (u 0.25), between v 0.12 and 0.84
    for uc in (0.75, 0.25):
        du = np.minimum(np.abs(U - uc), 1 - np.abs(U - uc))
        panel = (du < 0.17) & (V > 0.12) & (V < 0.84)
        acc = np.maximum(acc, panel.astype(np.float32))
        # thin white pinstripes framing the panel
        edge = (np.abs(du - 0.155) < 0.006) & (V > 0.14) & (V < 0.82)
        acc[edge] = 0
    # coloured cap band just below the LED zone and a foot band
    acc = np.maximum(acc, ((V > 0.865) & (V < 0.885)).astype(np.float32))
    acc = np.maximum(acc, ((V > 0.06) & (V < 0.085)).astype(np.float32))
    rgba = np.dstack([np.clip(rgb, 0, 1) * 255, acc * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    # brand text (white, alpha 0 so it stays white), front reads normally, back is mirrored for viewing from behind
    txt = vertical_text("AVAILABLE FOR PROMOTION", int(W * 0.24), int(H * 0.66), 120)  # unsold space, as on the boards
    for uc, mirror in ((0.75, False), (0.25, True)):
        t = txt.transpose(Image.FLIP_LEFT_RIGHT) if mirror else txt
        x = int(uc * W - t.width / 2)
        y = int((1 - 0.48) * H - t.height / 2)
        white = Image.new("RGBA", t.size, (250, 250, 250, 0))
        img.paste(white, (x, y), t)
    # soil stain at the foot
    a = np.asarray(img).astype(np.float32)
    stain = (1 - smooth(0.0, 0.05, V)) * (0.6 + 0.4 * np.asarray(
        Image.fromarray((rng.random((4, 32)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255)
    soil = np.array([120, 98, 66], np.float32)
    a[..., :3] = a[..., :3] * (1 - stain[..., None]) + soil * stain[..., None]
    a[..., 3] *= (1 - stain)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, "stumps_base.png"))
    print("stumps_base.png", W, H)


if __name__ == "__main__":
    main()
