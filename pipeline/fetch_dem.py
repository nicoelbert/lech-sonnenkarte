"""Lädt die Höhendaten des BEV (ALS, CC BY 4.0) für Lech in den Ordner data/.

- dtm8.tif  : Geländemodell der ganzen 50-km-Kachel in 8 m (Fernhorizont, Schattenkarte)
- dsm1.tif  : Oberflächenmodell (mit Gebäuden und Bäumen) in 1 m rund um den Ort
"""
import sys, time
from pathlib import Path
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import from_bounds, Window
from rasterio.transform import from_origin

BASE = "/vsicurl/https://data.bev.gv.at/download/ALS/{k}/20240915/ALS_{k}_CRS3035RES50000mN2650000E4300000.tif"
OUT = Path(__file__).resolve().parent.parent / "data"
OUT.mkdir(exist_ok=True)

# 1-m-Bereich (EPSG:3035): Zug bis Rüfikopf, Zürs bis Oberlech/Kriegerhorn
DSM_BOUNDS = (4326000, 2671000, 4334500, 2680500)


def fetch_dtm8():
    dst = OUT / "dtm8.tif"
    if dst.exists():
        return
    with rasterio.open(BASE.format(k="DTM")) as ds:
        f = 8
        h, w = ds.height // f, ds.width // f
        a = ds.read(1, out_shape=(h, w), resampling=Resampling.average)
        tr = from_origin(ds.bounds.left, ds.bounds.top, ds.width / w, ds.height / h)
        prof = dict(driver="GTiff", height=h, width=w, count=1, dtype="float32", crs=ds.crs,
                    transform=tr, compress="deflate", predictor=3, tiled=True, nodata=ds.nodata)
        with rasterio.open(dst, "w", **prof) as o:
            o.write(a, 1)
    print("dtm8", a.shape, flush=True)


def fetch_dsm1():
    dst = OUT / "dsm1.tif"
    if dst.exists():
        return
    with rasterio.open(BASE.format(k="DSM")) as ds:
        win = from_bounds(*DSM_BOUNDS, ds.transform).round_offsets().round_lengths()
        W, H = int(win.width), int(win.height)
        tr = ds.window_transform(win)
        prof = dict(driver="GTiff", height=H, width=W, count=1, dtype="float32", crs=ds.crs,
                    transform=tr, compress="deflate", predictor=3, tiled=True, nodata=ds.nodata,
                    BIGTIFF="IF_SAFER")
        step = 1024
        t = time.time()
        with rasterio.open(dst, "w", **prof) as o:
            for r in range(0, H, step):
                hh = min(step, H - r)
                a = ds.read(1, window=Window(win.col_off, win.row_off + r, W, hh))
                o.write(a, 1, window=Window(0, r, W, hh))
                print(f"dsm1 row {r}/{H} {time.time()-t:.0f}s", flush=True)


if __name__ == "__main__":
    fetch_dtm8()
    fetch_dsm1()
    print("done")
