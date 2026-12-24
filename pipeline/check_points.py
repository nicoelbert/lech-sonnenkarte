"""Hilfsskript: Höhenmodell rund um jeden Terrassenpunkt als Bild, um Punkte auf Dächern zu erkennen."""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw
import compute as c

dsm = c.Multi(c.Grid(c.DATA / "dsm1.tif"), c.Grid(c.DATA / "dsm1_west.tif"))
out = c.DATA / "check"; out.mkdir(exist_ok=True)
H, S = 30, 8
tiles = []
for v in json.load(open(c.ROOT / "pipeline" / "venues.json")):
    if sys.argv[1:] and v["id"] not in sys.argv[1:]: continue
    x0, y0 = c.to3035.transform(v["osm_lon"], v["osm_lat"])
    x, y = x0 + v["dx"], y0 + v["dy"]
    gx, gy = np.meshgrid(x + np.arange(-H, H) + .5, y - np.arange(-H, H) - .5)
    z = dsm.sample(gx.ravel(), gy.ravel()).reshape(gx.shape)
    zc = float(np.nanmedian(z[H-1:H+2, H-1:H+2]))
    rel = np.clip((z - zc + 10) / 20, 0, 1)            # -10 m … +10 m
    rgb = np.stack([rel * 255, 255 - np.abs(rel - .5) * 510, (1 - rel) * 255], -1).astype(np.uint8)
    im = Image.fromarray(rgb).resize((2 * H * S, 2 * H * S), Image.NEAREST)
    d = ImageDraw.Draw(im)
    for m in range(-H, H + 1, 10):
        p = (m + H) * S; d.line([(p, 0), (p, 2*H*S)], fill=(0, 0, 0)); d.line([(0, p), (2*H*S, p)], fill=(0, 0, 0))
    d.ellipse([H*S-6, H*S-6, H*S+6, H*S+6], outline=(0, 0, 0), width=3)
    d.text((4, 4), f"{v['id']} z={zc:.0f} (rot=hoeher, blau=tiefer, +-10m)", fill=(0, 0, 0))
    tiles.append(im)
cols = 3
sheet = Image.new("RGB", (cols * 2*H*S, math.ceil(len(tiles) / cols) * 2*H*S), "white")
for i, t in enumerate(tiles):
    sheet.paste(t, ((i % cols) * 2*H*S, (i // cols) * 2*H*S))
sheet.save(out / "sheet.png"); print(sheet.size)
