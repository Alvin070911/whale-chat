from PIL import Image, ImageDraw
import os, sys

repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
src = os.path.join(repo, "assets", "icon-source.png")

img = Image.open(src).convert("RGBA")
assert img.width == img.height, "图标要正方形"
size = img.width

# 1) 把圆角框外面的白角抠成透明（从四个角泛洪）
rgb = img.convert("RGB")
key = (255, 0, 255)
for xy in [(0, 0), (size - 1, 0), (0, size - 1), (size - 1, size - 1)]:
    ImageDraw.floodfill(rgb, xy, key, thresh=28)

pixels = rgb.load()
alpha = img.split()[3]
out = img.copy()
op = out.load()
for y in range(size):
    for x in range(size):
        r, g, b = pixels[x, y]
        if (r, g, b) == key:
            op[x, y] = (0, 0, 0, 0)

# 2) 桌面 ICO + PNG
assets = os.path.join(repo, "apps", "desktop-ui", "assets")
os.makedirs(assets, exist_ok=True)
out.resize((256, 256), Image.LANCZOS).save(os.path.join(assets, "icon-256.png"))
out.save(
    os.path.join(assets, "icon.ico"),
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)

# 3) 安卓 mipmap
res = os.path.join(repo, "apps", "android-kotlin", "app", "src", "main", "res")
for folder, px in [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]:
    target = os.path.join(res, folder)
    os.makedirs(target, exist_ok=True)
    out.resize((px, px), Image.LANCZOS).save(os.path.join(target, "ic_launcher.png"))

print("icon generated", size)
