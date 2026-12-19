#!/usr/bin/env python3
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / "public" / "icons"
ROOT.mkdir(parents=True, exist_ok=True)

BG = (244, 240, 232, 255)
CARD = (255, 252, 247, 255)
INK = (28, 25, 21, 255)
ACCENT = (196, 92, 38, 255)
SAGE = (63, 107, 74, 255)


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)
    pad = int(size * (0.18 if maskable else 0.08))
    draw.rounded_rectangle((pad, pad, size - pad, size - pad), radius=int(size * 0.18), fill=CARD)
    inner = pad + int(size * 0.08)
    # bento tiles
    gap = int(size * 0.035)
    left = inner
    top = inner
    right = size - inner
    bottom = size - inner
    mid_x = left + int((right - left) * 0.58)
    mid_y = top + int((bottom - top) * 0.48)
    draw.rounded_rectangle((left, top, mid_x - gap, bottom), radius=int(size * 0.06), fill=ACCENT)
    draw.rounded_rectangle((mid_x, top, right, mid_y - gap), radius=int(size * 0.05), fill=SAGE)
    draw.rounded_rectangle((mid_x, mid_y, right, bottom), radius=int(size * 0.05), fill=(212, 160, 23, 255))
    # calorie ring hint
    cx = (left + mid_x - gap) // 2
    cy = (top + bottom) // 2
    r = int(size * 0.13)
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=CARD, width=max(3, size // 42))
    return img


for size, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png")]:
    draw_icon(size).save(ROOT / name)

draw_icon(512, maskable=True).save(ROOT / "icon-512-maskable.png")
print("icons written to", ROOT)
