#!/usr/bin/env python3
"""Generate ZUM app icons + og-image. Run: python3 dev/make-icons.py

DEPRECATED: the shipped icons and og:image now come from hand-picked art
(icon.jpeg and splash.jpeg in the repo root). The icon PNGs are simple
LANCZOS resizes of icon.jpeg (the maskable variant pastes 410px of art
centered on a 512px #02110d canvas for the safe zone), and splash.jpeg is
used directly as og:image / twitter:image. This script draws the original
procedural icons and is kept for reference only.
"""

import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BG0 = (13, 74, 57)  # jungle green
BG1 = (2, 17, 13)  # near-black green
GOLD = (255, 214, 10)
MARBLE_COLORS = [
    (255, 59, 48),  # red
    (255, 214, 10),  # gold
    (52, 199, 89),  # green
    (10, 132, 255),  # blue
    (191, 90, 242),  # purple
    (255, 149, 0),  # orange
]


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def radial_bg(size, maskable=False):
    """Deep jungle radial gradient, brighter at the top."""
    img = Image.new("RGB", (size, size), BG1)
    d = ImageDraw.Draw(img)
    cx, cy = size / 2, size * 0.42
    max_r = size * 0.75
    steps = 48
    for i in range(steps, 0, -1):
        r = max_r * i / steps
        col = lerp(BG1, BG0, 1 - i / steps)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
    return img


def marble(img, cx, cy, r, color):
    """Glossy marble: dark rim, shaded body, specular highlight."""
    d = ImageDraw.Draw(img)
    dark = lerp(color, (0, 0, 0), 0.55)
    mid = color
    light = lerp(color, (255, 255, 255), 0.45)
    hi = lerp(color, (255, 255, 255), 0.85)
    # body with fake radial shading (concentric steps toward upper-left)
    for i in range(10, 0, -1):
        t = i / 10
        rr = r * t
        ox, oy = -r * 0.28 * (1 - t), -r * 0.3 * (1 - t)
        col = lerp(mid, light, (1 - t) ** 1.4)
        d.ellipse([cx + ox - rr, cy + oy - rr, cx + ox + rr, cy + oy + rr], fill=col)
    # rim
    d.ellipse(
        [cx - r, cy - r, cx + r, cy + r], outline=dark, width=max(2, int(r * 0.12))
    )
    # specular
    sr = r * 0.22
    d.ellipse(
        [
            cx - r * 0.52 - sr,
            cy - r * 0.55 - sr * 0.6,
            cx - r * 0.52 + sr,
            cy - r * 0.55 + sr * 0.6,
        ],
        fill=hi,
    )


def spiral_marbles(img, cx, cy, scale, color_count=6, turns=1.9):
    """A ring of glossy marbles on a spiral, like the game board."""
    n = 16
    for i in range(n):
        t = i / (n - 1)
        theta = -math.pi / 2 + t * turns * 2 * math.pi
        r = scale * (0.94 - 0.5 * t)
        x = cx + math.cos(theta) * r
        y = cy + math.sin(theta) * r
        mr = scale * (0.155 - 0.05 * t)
        col = MARBLE_COLORS[i % color_count]
        # soft glow
        glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gc = col + (70,)
        gd.ellipse([x - mr * 1.7, y - mr * 1.7, x + mr * 1.7, y + mr * 1.7], fill=gc)
        glow = glow.filter(ImageFilter.GaussianBlur(mr * 0.5))
        img.paste(glow, (0, 0), glow)
        marble(img, x, y, mr, col)


def shooter(img, cx, cy, scale):
    """Gold ring shooter with a dark hole at the center."""
    d = ImageDraw.Draw(img)
    r = scale * 0.3
    # glow
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse(
        [cx - r * 1.5, cy - r * 1.5, cx + r * 1.5, cy + r * 1.5], fill=GOLD + (90,)
    )
    glow = glow.filter(ImageFilter.GaussianBlur(r * 0.4))
    img.paste(glow, (0, 0), glow)
    d = ImageDraw.Draw(img)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(212, 160, 23))
    d.ellipse(
        [cx - r * 0.82, cy - r * 0.82, cx + r * 0.82, cy + r * 0.82], fill=(122, 90, 6)
    )
    d.ellipse([cx - r * 0.6, cy - r * 0.6, cx + r * 0.6, cy + r * 0.6], fill=(5, 5, 5))
    # gems around the ring
    for i in range(6):
        a = i * math.pi / 3 + 0.4
        gx, gy = cx + math.cos(a) * r * 0.82, cy + math.sin(a) * r * 0.82
        gr = r * 0.09
        d.ellipse(
            [gx - gr, gy - gr, gx + gr, gy + gr],
            fill=MARBLE_COLORS[i % len(MARBLE_COLORS)],
        )


def find_font(bold=True):
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Black.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial Bold.ttf",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


def make_icon(size, maskable=False, path=None):
    img = radial_bg(size)
    art = size * (0.62 if maskable else 0.86)
    cx, cy = size / 2, size / 2
    spiral_marbles(img, cx, cy, art / 2)
    shooter(img, cx, cy, art / 2)
    if maskable:
        img = img.resize((size, size), Image.LANCZOS)
    if path:
        img.save(path)
        print("wrote", path)
    return img


def make_og():
    w, h = 1200, 630
    img = Image.new("RGB", (w, h), BG1)
    d = ImageDraw.Draw(img)
    # horizontal gradient
    for x in range(w):
        t = x / w
        d.line(
            [(x, 0), (x, h)],
            fill=lerp((3, 33, 27), (10, 61, 47), math.sin(t * math.pi)),
        )
    # spiral art on the right
    spiral_marbles(img, 920, 315, 250)
    shooter(img, 920, 315, 250)
    # title
    font = None
    fp = find_font()
    if fp:
        try:
            font = ImageFont.truetype(fp, 150)
        except Exception:
            font = None
    if font is None:
        font = ImageFont.load_default()
    text = "ZUM"
    # shadow + gold face
    d.text((72, 170), text, font=font, fill=(10, 61, 47))
    d.text((64, 160), text, font=font, fill=GOLD)
    sub = ImageFont.load_default()
    try:
        sub = ImageFont.truetype(fp, 34) if fp else sub
    except Exception:
        pass
    d.text((70, 350), "ARCADE MARBLE BLASTER", font=sub, fill=(143, 199, 178))
    d.text(
        (70, 410),
        "match 3+  ·  chain combos  ·  beat the clock",
        font=sub,
        fill=(120, 170, 150),
    )
    img.save(os.path.join(OUT, "og-image.jpg"), quality=88)
    print("wrote og-image.jpg")


if __name__ == "__main__":
    make_icon(512, path=os.path.join(OUT, "icon-512.png"))
    make_icon(512, maskable=True, path=os.path.join(OUT, "icon-maskable-512.png"))
    make_icon(192, path=os.path.join(OUT, "icon-192.png"))
    make_icon(180, path=os.path.join(OUT, "apple-touch-icon.png"))
    make_icon(48, path=os.path.join(OUT, "favicon.png"))
    make_og()
