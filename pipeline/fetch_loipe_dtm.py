"""Lädt das 1-m-Geländemodell (ohne Bewuchs) für den Loipenkorridor nach data/dtm1_loipe.tif."""
import fetch_dem as f
import rasterio
from rasterio.windows import from_bounds
with rasterio.open(f.BASE.format(k="DTM")) as ds:
    win = from_bounds(4323000, 2674500, 4331800, 2678200, ds.transform).round_offsets().round_lengths()
    a = ds.read(1, window=win)
    prof = dict(driver="GTiff", height=a.shape[0], width=a.shape[1], count=1, dtype="float32", crs=ds.crs,
                transform=ds.window_transform(win), compress="deflate", predictor=3, tiled=True, nodata=ds.nodata)
    with rasterio.open(f.OUT / "dtm1_loipe.tif", "w", **prof) as o:
        o.write(a, 1)
print("dtm1", a.shape)
