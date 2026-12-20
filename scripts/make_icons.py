#!/usr/bin/env python3
"""Render crisp SmartCal PWA icons directly from public/smartcal-logo.svg using headless Chromium."""
from pathlib import Path
import subprocess
import tempfile
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
SVG_PATH = REPO_ROOT / "public" / "smartcal-logo.svg"
OUT_DIR = REPO_ROOT / "public" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)

BROWSER_CANDIDATES = [
    Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
]


def find_browser() -> Path:
    for candidate in BROWSER_CANDIDATES:
        if candidate.exists():
            return candidate
    raise FileNotFoundError("No Chromium browser found for SVG rendering.")


def build_html(svg_markup: str, logo_pct: int) -> str:
    return f"""<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {{
    margin: 0;
    padding: 0;
    width: 1024px;
    height: 1024px;
    overflow: hidden;
    background:
      radial-gradient(circle at 24% 18%, #FFFFFF 0%, #F5F9FF 48%, #EBF3FF 100%);
    display: grid;
    place-items: center;
  }}
  svg {{
    width: {logo_pct}%;
    height: {logo_pct}%;
    display: block;
    overflow: visible;
  }}
</style>
</head>
<body>
{svg_markup}
</body>
</html>"""


def render_master(browser: Path, svg_markup: str, logo_pct: int, out_png: Path, tmp_dir: Path, name: str) -> Image.Image:
    html_file = tmp_dir / f"{name}.html"
    html_file.write_text(build_html(svg_markup, logo_pct), encoding="utf-8")
    user_data = tmp_dir / f"{name}-profile"
    user_data.mkdir(exist_ok=True)

    cmd = [
        str(browser),
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        f"--user-data-dir={user_data}",
        "--force-device-scale-factor=1",
        "--window-size=1024,1024",
        f"--screenshot={out_png}",
        html_file.as_uri(),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if res.returncode != 0 or not out_png.exists():
        raise RuntimeError(f"Browser render failed ({res.returncode}): {res.stderr}")
    return Image.open(out_png).convert("RGBA").crop((0, 0, 1024, 1024))


def main() -> None:
    browser = find_browser()
    svg_markup = SVG_PATH.read_text(encoding="utf-8")

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        standard = render_master(browser, svg_markup, 70, tmp_dir / "standard.png", tmp_dir, "standard")
        maskable = render_master(browser, svg_markup, 60, tmp_dir / "maskable.png", tmp_dir, "maskable")

        outputs = [
            (standard, 192, "smartcal-192.png"),
            (standard, 512, "smartcal-512.png"),
            (standard, 180, "smartcal-apple-touch-icon.png"),
            (maskable, 512, "smartcal-512-maskable.png"),
            # Legacy filenames kept updated for existing bookmarks/links
            (standard, 192, "icon-192.png"),
            (standard, 512, "icon-512.png"),
            (standard, 180, "apple-touch-icon.png"),
            (maskable, 512, "icon-512-maskable.png"),
        ]
        for master, size, filename in outputs:
            master.resize((size, size), Image.Resampling.LANCZOS).save(OUT_DIR / filename, optimize=True)

    print("Crisp SVG-rendered SmartCal icons written to", OUT_DIR)


if __name__ == "__main__":
    main()
