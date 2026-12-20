#!/usr/bin/env python3
"""Generate SmartCal PWA icons in the cool cobalt Bento palette."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / "public" / "icons"
ROOT.mkdir(parents=True, exist_ok=True)

BG = (243, 246, 251, 255)
CARD = (255, 255, 255, 255)
BORDER = (226, 232, 240, 255)
BLUE = (37, 99, 235, 255)
BLUE_DARK = (29, 78, 216, 255)
SKY = (56, 189, 248, 255)
SLATE = (148, 163, 184, 130)
TRACK = (219, 234, 254, 255)


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    # Supersample 2x for crisp anti-aliased arcs and rounded shapes
    scale = 2
    s = size * scale
    img = Image.new("RGBA", (s, s), BG)
    draw = ImageDraw.Draw(img, "RGBA")

    pad = int(s * (0.14 if maskable else 0.06))
    card_radius = int(s * 0.22)
    draw.rounded_rectangle((pad, pad, s - pad, s - pad), radius=card_radius, fill=CARD, outline=BORDER, width=max(2, s // 180))

    # Subtle blue Bento wash in bottom-left
    cx = s // 2
    cy = s // 2
    r = int(s * (0.27 if maskable else 0.30))
    ring_w = max(8, int(s * 0.052))

    # Background ring track
    bbox = (cx - r, cy - r, cx + r, cy + r)
    draw.arc(bbox, start=0, end=360, fill=TRACK, width=ring_w)

    # Outer C-arc (blue calorie progress ring)
    draw.arc(bbox, start=48, end=316, fill=BLUE, width=ring_w)
    # Sky highlight tip on top-right
    draw.arc(bbox, start=276, end=316, fill=SKY, width=ring_w)

    # Rounded end caps for arc
    import math
    for deg, color in [(48, BLUE_DARK), (316, SKY)]:
        rad = math.radians(deg)
        ex = cx + r * math.cos(rad)
        ey = cy + r * math.sin(rad)
        cap_r = ring_w / 2
        draw.ellipse((ex - cap_r, ey - cap_r, ex + cap_r, ey + cap_r), fill=color)

    # Muted Smart family inner vertical/L stroke + stylized S hint
    m = r * 0.42
    sw = max(6, int(s * 0.04))
    draw.line([(cx - m * 0.15, cy - m * 1.15), (cx - m * 0.15, cy + m * 1.15)], fill=SLATE, width=sw)
    draw.line([(cx - m * 0.15, cy + m * 1.15), (cx + m * 0.85, cy + m * 1.15)], fill=SLATE, width=sw)
    draw.ellipse((cx - m * 0.9, cy - m * 0.55, cx + m * 0.4, cy + m * 0.25), outline=SLATE, width=max(4, sw - 2))

    # Small emerald protein dot accent on the bottom-right corner inside ring
    dr = max(5, int(s * 0.032))
    dx = cx + int(r * 0.58)
    dy = cy - int(r * 0.58)
    draw.ellipse((dx - dr, dy - dr, dx + dr, dy + dr), fill=SKY)

    return img.resize((size, size), Image.Resampling.LANCZOS)


for size, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png")]:
    draw_icon(size).save(ROOT / name)

draw_icon(512, maskable=True).save(ROOT / "icon-512-maskable.png")
print("Blue Bento SmartCal icons written to", ROOT)
