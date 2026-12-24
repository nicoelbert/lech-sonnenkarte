"""Rechnet je Terrasse die Horizontlinie und schreibt die Daten für die App nach docs/data/.

Horizont: für 720 Himmelsrichtungen (0,5°) der höchste Winkel, unter dem Gelände, Gebäude
oder Bäume erscheinen. Nah (bis 600 m) aus dem 1-m-Oberflächenmodell, fern (bis 30 km) aus
dem 8-m-Geländemodell. Die App vergleicht das mit dem Sonnenstand.
"""
import json, math
from pathlib import Path
import numpy as np
import rasterio
from pyproj import Transformer
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data", ROOT / "docs" / "data"
OUT.mkdir(parents=True, exist_ok=True)

to3035 = Transformer.from_crs(4326, 3035, always_xy=True)
to4326 = Transformer.from_crs(3035, 4326, always_xy=True)

N_AZ = 720
EYE = 1.2            # Sitzhöhe über der Terrasse
NEAR_MAX, NEAR_STEP, NEAR_MIN = 600.0, 0.5, 2.0
FAR_MAX, FAR_STEP = 30000.0, 8.0
R_EFF = 6371000.0 / (1 - 0.13)   # Erdkrümmung mit Standardrefraktion


def convergence(lon, lat):
    """Winkel (rad), um den Gitternord gegen geografisch Nord gedreht ist (im Uhrzeigersinn positiv)."""
    x0, y0 = to3035.transform(lon, lat)
    x1, y1 = to3035.transform(lon, lat + 0.01)
    return math.atan2(x1 - x0, y1 - y0)


class Multi:
    """Mehrere Raster wie eines abfragen (das erste mit Wert gewinnt)."""
    def __init__(self, *grids):
        self.grids = grids

    def sample(self, x, y):
        out = self.grids[0].sample(x, y)
        for g in self.grids[1:]:
            m = np.isnan(out)
            if m.any():
                out[m] = g.sample(x[m], y[m])
        return out


class Grid:
    def __init__(self, path):
        with rasterio.open(path) as ds:
            self.a = ds.read(1)
            self.t = ds.transform
            nd = ds.nodata
        if nd is not None:
            self.a = np.where(self.a == nd, np.nan, self.a)
        self.a = np.where(self.a < -100, np.nan, self.a)
        self.h, self.w = self.a.shape

    def sample(self, x, y):
        c = np.floor((x - self.t.c) / self.t.a).astype(np.int64)
        r = np.floor((y - self.t.f) / self.t.e).astype(np.int64)
        ok = (c >= 0) & (c < self.w) & (r >= 0) & (r < self.h)
        out = np.full(x.shape, np.nan, dtype=np.float32)
        out[ok] = self.a[r[ok], c[ok]]
        return out


def horizon(x, y, z, dsm, dtm, conv, n_az=N_AZ):
    az = np.arange(n_az) * (2 * math.pi / n_az) + conv      # Gitterazimut
    sx, sy = np.sin(az)[:, None], np.cos(az)[:, None]
    best = np.full(n_az, -0.5)
    for grid, d in ((dsm, np.arange(NEAR_MIN, NEAR_MAX, NEAR_STEP)), (dtm, np.arange(NEAR_MAX, FAR_MAX, FAR_STEP))):
        zz = grid.sample(x + sx * d[None, :], y + sy * d[None, :])
        ang = np.arctan2(zz - z - d[None, :] ** 2 / (2 * R_EFF), d[None, :])
        ang = np.where(np.isnan(ang), -1.0, ang)
        best = np.maximum(best, ang.max(axis=1))
    return np.degrees(best)


def loipe(dsm, dtm):
    """Loipe Lech – Zug – Älpele – Spullerwald: Linien für die Karte und Horizont alle ~60 m."""
    els = json.load(open(DATA / "loipe.json"))["elements"]
    lines = []
    for e in els:
        if e.get("tags", {}).get("piste:type") != "nordic":
            continue
        if e["type"] == "way":
            lines.append([(p["lon"], p["lat"]) for p in e["geometry"]])
        else:
            for m in e.get("members", []):
                if m.get("geometry"):
                    lines.append([(p["lon"], p["lat"]) for p in m["geometry"]])
    seen, uniq = set(), []
    for l in lines:
        k = (l[0], l[-1], len(l))
        if k not in seen and len(l) > 1:
            seen.add(k); uniq.append(l)
    conv = convergence(10.09, 47.2)
    dtm1 = Grid(DATA / "dtm1_loipe.tif")
    pts, taken, moved = [], [], 0
    for li, l in enumerate(uniq):
        xy = np.array([to3035.transform(lo, la) for lo, la in l])
        seg = np.hypot(*np.diff(xy, axis=0).T)
        cum = np.concatenate([[0], np.cumsum(seg)])
        for d in np.arange(min(30, cum[-1] / 2), cum[-1], 60):
            x, y = np.interp(d, cum, xy[:, 0]), np.interp(d, cum, xy[:, 1])
            if any((x - a) ** 2 + (y - b) ** 2 < 35 ** 2 for a, b in taken):
                continue       # parallele Spuren nicht doppelt zählen
            taken.append((x, y))
            # Die OSM-Linie liegt oft ein paar Meter neben der Spur unter Bäumen:
            # in 8 m Umkreis die freieste Stelle suchen (Oberfläche minus Gelände am kleinsten).
            off = np.arange(-8, 9)
            gx, gy = np.meshgrid(x + off, y + off)
            nd = (dsm.sample(gx.ravel(), gy.ravel()) - dtm1.sample(gx.ravel(), gy.ravel())).reshape(gx.shape)
            if np.isfinite(nd).all():
                c = np.cumsum(np.cumsum(np.pad(nd, ((1, 0), (1, 0))), 0), 1)
                box = (c[5:, 5:] - c[:-5, 5:] - c[5:, :-5] + c[:-5, :-5]) / 25     # 5×5-Mittel
                box = box + 0.02 * np.hypot(*np.meshgrid(off[2:-2], off[2:-2]))        # nahe Stellen bevorzugen
                r, q = np.unravel_index(np.argmin(box), box.shape)
                x, y = float(gx[r + 2, q + 2]), float(gy[r + 2, q + 2])
                z = float(dtm1.sample(np.array([x]), np.array([y]))[0])
                moved += 1
            else:
                z = float(dtm.sample(np.array([x]), np.array([y]))[0])
            hz = horizon(x, y, z + 1.5, dsm, dtm, conv, 360)
            lon, lat = to4326.transform(x, y)
            pts.append(dict(lon=round(lon, 6), lat=round(lat, 6), horizon=[int(round(h * 10)) for h in hz]))
    json.dump(dict(step=1, unit=0.1,
                   lines=[[[round(lo, 6), round(la, 6)] for lo, la in l] for l in uniq], points=pts),
              open(OUT / "loipe.json", "w"), separators=(",", ":"))
    lons = [p["lon"] for p in pts]
    print(f"Loipe: {moved} von {len(pts)} Punkten in die Schneise gesetzt")
    print(f"Loipe: {len(uniq)} Linien, {len(pts)} Punkte, lon {min(lons):.3f}–{max(lons):.3f}")


def pisten():
    """Pisten und Lifte aus OpenStreetMap als schlanke Linien für die Karte."""
    src = DATA / "pisten.json"
    if not src.exists():
        return
    feats = []
    for e in json.load(open(src))["elements"]:
        t = e.get("tags", {})
        if "geometry" not in e or t.get("area") == "yes":
            continue
        if "aerialway" in t:
            props = dict(k="lift", n=t.get("name", ""))
        else:
            d = t.get("piste:difficulty", "")
            cls = {"novice": "blau", "easy": "blau", "intermediate": "rot", "advanced": "schwarz",
                   "expert": "schwarz", "extreme": "schwarz", "freeride": "route"}.get(d, "blau")
            props = dict(k=cls, n=t.get("name", "") or t.get("piste:name", ""))
        feats.append(dict(type="Feature", properties=props, geometry=dict(
            type="LineString", coordinates=[[round(p["lon"], 5), round(p["lat"], 5)] for p in e["geometry"]])))
    json.dump(dict(type="FeatureCollection", features=feats), open(OUT / "pisten.json", "w"),
              ensure_ascii=False, separators=(",", ":"))
    print("Pisten und Lifte:", len(feats))


def fine(dsm, dtm):
    """Feines Oberflächenraster (Häuser, Bäume) für Lech Dorf, Oberlech und Zug: ein Viertel der
    Zellgröße des Geländeausschnitts und an dessen Zellen ausgerichtet, je Zelle der höchste Wert."""
    X0, Y1 = 4322500, 2681000                       # linke obere Ecke des Geländeausschnitts
    gc0 = int(round((X0 - dtm.t.c) / dtm.t.a)); gr0 = int(round((Y1 - dtm.t.f) / dtm.t.e))
    xl, yt, cell = dtm.t.c + gc0 * dtm.t.a, dtm.t.f + gr0 * dtm.t.e, dtm.t.a
    xs, ys = zip(*(to3035.transform(lo, la) for lo in (10.094, 10.148) for la in (47.196, 47.224)))
    c0 = int((min(xs) - xl) / cell) // 2 * 2; c1 = int((max(xs) - xl) / cell) // 2 * 2
    r0 = int((yt - max(ys)) / cell) // 2 * 2; r1 = int((yt - min(ys)) / cell) // 2 * 2
    K = 4
    fc = cell / K
    fw, fh = (c1 - c0) * K, (r1 - r0) * K
    gx = xl + c0 * cell + (np.arange(fw) + 0.5) * fc
    gy = yt - r0 * cell - (np.arange(fh) + 0.5) * fc
    X, Y = np.meshgrid(gx, gy)
    z = np.full(X.shape, np.nan, np.float32)
    for ox in (-0.5, 0.5):
        for oy in (-0.5, 0.5):
            z = np.fmax(z, dsm.sample((X + ox).ravel(), (Y + oy).ravel()).reshape(X.shape))
    hole = np.isnan(z)
    if hole.any():
        z[hole] = dtm.sample(X[hole], Y[hole])
    dm = np.clip(np.nan_to_num(z, nan=0) * 10, 0, 65535).astype(np.uint16)
    rgb = np.zeros(z.shape + (3,), np.uint8)
    rgb[..., 0], rgb[..., 1] = dm >> 8, dm & 255
    Image.fromarray(rgb).save(OUT / "fine.png", optimize=True)
    x0, x1, y0, y1 = xl + c0 * cell, xl + c1 * cell, yt - r0 * cell, yt - r1 * cell
    corners = [to4326.transform(*p) for p in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    meta = dict(width=fw, height=fh, k=K, c0=c0, r0=r0, max=float(np.nanmax(z)), holes=int(hole.sum()),
                corners=[[round(lo, 6), round(la, 6)] for lo, la in corners])
    json.dump(meta, open(OUT / "fine.json", "w"))
    print(meta)


def main():
    dsm, dtm = Multi(Grid(DATA / "dsm1.tif"), Grid(DATA / "dsm1_west.tif")), Grid(DATA / "dtm8.tif")
    venues = json.load(open(ROOT / "pipeline" / "venues.json"))
    out = []
    for v in venues:
        x0, y0 = to3035.transform(v["osm_lon"], v["osm_lat"])
        conv = convergence(v["osm_lon"], v["osm_lat"])
        # Versatz ist in geografisch Ost/Nord angegeben
        x = x0 + v["dx"] * math.cos(conv) + v["dy"] * math.sin(conv)
        y = y0 - v["dx"] * math.sin(conv) + v["dy"] * math.cos(conv)
        hs, zs = [], []
        for ox, oy in ((0, 0), (2.5, 0), (-2.5, 0), (0, 2.5), (0, -2.5)):
            px, py = x + ox, y + oy
            gx, gy = np.meshgrid(px + np.arange(-1, 2), py + np.arange(-1, 2))
            z = float(np.nanmedian(dsm.sample(gx.ravel(), gy.ravel())))
            zs.append(z)
            hs.append(horizon(px, py, z + EYE, dsm, dtm, conv))
        hz = np.median(np.array(hs), axis=0)
        lon, lat = to4326.transform(x, y)
        ground = float(dtm.sample(np.array([x]), np.array([y]))[0])
        out.append(dict(id=v["id"], name=v["name"], area=v["area"], kind=v["kind"], fav=v["fav"],
                        lat=round(lat, 6), lon=round(lon, 6), ele=int(round(np.median(zs))),
                        horizon=[int(round(h * 10)) for h in hz],
                        **{k: v[k] for k in ("phone", "website") if v.get(k)}))
        s = hz[240:481]   # Südhälfte 120°–240°
        print(f"{v['name']:16s} ele {np.median(zs):7.1f}  dsm-dtm {np.median(zs)-ground:+5.1f}  "
              f"Horizont Süd min {s.min():5.1f} med {np.median(s):5.1f} max {s.max():5.1f}  "
              f"Streuung {np.median(np.ptp(np.array(hs), axis=0)):.1f}")
    json.dump(dict(step=360 / N_AZ, unit=0.1, venues=out), open(OUT / "venues.json", "w"),
              ensure_ascii=False, separators=(",", ":"))

    loipe(dsm, dtm)
    pisten()
    fine(dsm, dtm)

    # Geländeausschnitt für die Schattenkarte im Browser (8 m, Dezimeter in R/G eines PNG)
    X0, X1, Y0, Y1 = 4322500, 4337000, 2667500, 2681000
    c0 = int(round((X0 - dtm.t.c) / dtm.t.a)); c1 = int(round((X1 - dtm.t.c) / dtm.t.a))
    r0 = int(round((Y1 - dtm.t.f) / dtm.t.e)); r1 = int(round((Y0 - dtm.t.f) / dtm.t.e))
    a = dtm.a[r0:r1, c0:c1]
    dm = np.clip(np.nan_to_num(a, nan=0) * 10, 0, 65535).astype(np.uint16)
    rgb = np.zeros(a.shape + (3,), np.uint8)
    rgb[..., 0], rgb[..., 1] = dm >> 8, dm & 255
    Image.fromarray(rgb).save(OUT / "dem.png", optimize=True)
    xl, xr = dtm.t.c + c0 * dtm.t.a, dtm.t.c + c1 * dtm.t.a
    yt, yb = dtm.t.f + r0 * dtm.t.e, dtm.t.f + r1 * dtm.t.e
    corners = [to4326.transform(*p) for p in ((xl, yt), (xr, yt), (xr, yb), (xl, yb))]
    lonc, latc = to4326.transform((xl + xr) / 2, (yt + yb) / 2)
    meta = dict(width=int(a.shape[1]), height=int(a.shape[0]), cell=dtm.t.a,
                corners=[[round(lo, 6), round(la, 6)] for lo, la in corners],
                convergence=math.degrees(convergence(lonc, latc)),
                min=float(np.nanmin(a)), max=float(np.nanmax(a)))
    json.dump(meta, open(OUT / "dem.json", "w"))
    print(meta)


if __name__ == "__main__":
    main()
