"""Lädt den 1-m-Streifen fürs hintere Zugertal (Älpele, Spullerwald) nach data/dsm1_west.tif."""
import fetch_dem as f
import rasterio
from rasterio.windows import from_bounds
dst = f.OUT / "dsm1_west.tif"
with rasterio.open(f.BASE.format(k="DSM")) as ds:
    win = from_bounds(4322500, 2673500, 4326000, 2678500, ds.transform).round_offsets().round_lengths()
    a = ds.read(1, window=win)
    prof = dict(driver="GTiff", height=a.shape[0], width=a.shape[1], count=1, dtype="float32", crs=ds.crs,
                transform=ds.window_transform(win), compress="deflate", predictor=3, tiled=True, nodata=ds.nodata)
    with rasterio.open(dst, "w", **prof) as o:
        o.write(a, 1)
print("west", a.shape)
