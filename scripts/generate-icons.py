"""Generate every app icon size from the master Codexus Vector icon.

Usage: python3 scripts/generate-icons.py
Source: assets/brand/codexus-vector-icon-256.png (replace with a 1024 px master for sharper results)
"""
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/brand/codexus-vector-icon-256.png"
for candidate in ["codexus-vector-icon-1024.png", "codexus-vector-icon-512.png"]:
    if (ROOT / "assets/brand" / candidate).exists():
        SRC = ROOT / "assets/brand" / candidate
        break

src = Image.open(SRC).convert("RGBA")


def sized(n):
    img = src.resize((n, n), Image.LANCZOS)
    if n > src.width:
        img = img.filter(ImageFilter.UnsharpMask(radius=2, percent=60, threshold=2))
    return img


def save(img, path):
    path = ROOT / path
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)
    print("wrote", path.relative_to(ROOT))


master = sized(1024)
save(master, "build/icon.png")                       # electron-builder (mac icns, linux)
master.save(ROOT / "build/icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote build/icon.ico")
save(sized(512), "public/icon.png")
save(sized(192), "public/icon-192.png")
save(master, "assets/icon-only.png")                 # @capacitor/assets source
fg = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
fg.paste(sized(700), (162, 162))
save(fg, "assets/icon-foreground.png")
save(Image.new("RGBA", (1024, 1024), (31, 34, 54, 255)), "assets/icon-background.png")
splash = Image.new("RGBA", (2732, 2732), (20, 22, 42, 255))
splash.paste(sized(512), (1110, 1110), sized(512))
save(splash, "assets/splash.png")
save(splash, "assets/splash-dark.png")
for n in (16, 32, 48, 64, 128, 256, 512, 1024):
    save(sized(n), f"assets/brand/sizes/codexus-vector-{n}.png")
# HarmonyOS app and start window icons
save(sized(1024), "harmonyos/AppScope/resources/base/media/app_icon.png")
save(sized(1024), "harmonyos/entry/src/main/resources/base/media/icon.png")
save(sized(512), "harmonyos/entry/src/main/resources/base/media/startIcon.png")
