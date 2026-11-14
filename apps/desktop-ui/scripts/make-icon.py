from PIL import Image, ImageDraw
import math

SIZE = 256

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask

def gradient(size, top, bottom):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        # 斜向渐变
        for x in range(size):
            tt = min(1.0, (t * 0.7 + (x / (size - 1)) * 0.3))
            px[x, y] = lerp(top, bottom, tt)
    return img

base = gradient(SIZE, (255, 152, 181), (233, 76, 129))
mask = rounded_mask(SIZE, 58)
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
img.paste(base, (0, 0), mask)

draw = ImageDraw.Draw(img)

# 鲸鱼身体
body = [66, 96, 216, 186]
draw.ellipse(body, fill=(255, 255, 255, 245))

# 尾巴（尾巴在左边）
draw.polygon([(70, 148), (30, 112), (38, 150), (30, 190), (72, 160)], fill=(255, 255, 255, 245))

# 肚子阴影
draw.ellipse([92, 140, 206, 190], fill=(226, 240, 255, 255))

# 眼睛
draw.ellipse([168, 120, 184, 136], fill=(24, 25, 28, 255))
draw.ellipse([171, 123, 176, 128], fill=(255, 255, 255, 255))

# 水柱
draw.arc([110, 48, 136, 84], start=250, end=20, fill=(255, 255, 255, 210), width=7)
draw.arc([136, 40, 168, 80], start=230, end=10, fill=(255, 255, 255, 180), width=6)

img = img.resize((256, 256), Image.LANCZOS)
img.save(r"C:\Agent-Project\whale-chat\apps\desktop-ui\assets\icon-256.png")
sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
img.save(r"C:\Agent-Project\whale-chat\apps\desktop-ui\assets\icon.ico", sizes=sizes)
print("icon written")
