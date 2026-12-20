"""Render every desktop icon from branding/logo.svg. Needs: pip install playwright pillow"""
import io, pathlib
from PIL import Image
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
out = root / "src-tauri" / "icons"
out.mkdir(parents=True, exist_ok=True)
svg = (root / "branding" / "logo.svg").read_text()
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1024, "height": 1024})
    page.set_content("<style>body{margin:0}svg{width:1024px;height:1024px;display:block}</style>" + svg)
    master = Image.open(io.BytesIO(page.screenshot())).convert("RGBA")
    browser.close()
master.save(root / "branding" / "icon-1024.png")
for name, size in [("32x32", 32), ("128x128", 128), ("128x128@2x", 256), ("icon", 512)]:
    master.resize((size, size), Image.LANCZOS).save(out / f"{name}.png")
master.save(out / "icon.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
master.save(out / "icon.icns")
print("icons written")
