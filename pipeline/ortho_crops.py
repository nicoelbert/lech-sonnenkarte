"""Hilfsskript: Luftbild-Ausschnitte (basemap.at) je Lokal, um die Terrasse von Hand zu verorten."""
import io, json, math, sys, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
URL = "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg"
Z = 19

def tile_xy(lat, lon, z=Z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y

_cache = {}
def tile(x, y):
    if (x, y) not in _cache:
        req = urllib.request.Request(URL.format(z=Z, x=x, y=y), headers={"User-Agent": "lech-sonnenkarte/0.1"})
        _cache[(x, y)] = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert("RGB")
    return _cache[(x, y)]

def crop(lat, lon, half_m=50, size=640):
    mpp = 156543.03392 * math.cos(math.radians(lat)) / 2 ** Z
    half_px = half_m / mpp
    fx, fy = tile_xy(lat, lon)
    px, py = fx * 256, fy * 256
    x0, y0, x1, y1 = px - half_px, py - half_px, px + half_px, py + half_px
    canvas = Image.new("RGB", (int(x1 - x0) + 1, int(y1 - y0) + 1))
    for tx in range(int(x0 // 256), int(x1 // 256) + 1):
        for ty in range(int(y0 // 256), int(y1 // 256) + 1):
            canvas.paste(tile(tx, ty), (int(tx * 256 - x0), int(ty * 256 - y0)))
    im = canvas.resize((size, size), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    s = size / (2 * half_m)
    for m in range(-half_m, half_m + 1, 10):
        p = (m + half_m) * s
        col = (255, 255, 0) if m == 0 else (255, 255, 255)
        d.line([(p, 0), (p, size)], fill=col, width=1)
        d.line([(0, p), (size, p)], fill=col, width=1)
        if m % 20 == 0:
            d.text((p + 2, 2), f"{m:+d}", fill=(255, 255, 0))
            d.text((2, p + 2), f"{-m:+d}", fill=(255, 255, 0))
    return im

if __name__ == "__main__":
    venues = json.load(open(ROOT / "pipeline" / "candidates.json"))
    out = ROOT / "data" / "crops"; out.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1:]
    for v in venues:
        if only and v["id"] not in only: continue
        im = crop(v["lat"], v["lon"], v.get("half", 50))
        ImageDraw.Draw(im).text((250, 620), v["name"], fill=(255, 0, 255))
        im.save(out / f"{v['id']}.jpg", quality=80)
        print(v["id"])
