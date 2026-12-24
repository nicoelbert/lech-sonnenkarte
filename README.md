# Linda's Sonnenkarte

Eine Karte für Lech am Arlberg, die zeigt, wann auf welcher Terrasse die Sonne scheint:
für jeden Tag der Wintersaison und jede Uhrzeit. Ein Saisonbild je Terrasse zeigt, wie sich
die Sonnenstunden von Dezember bis April verschieben. Dazu die Loipe von Lech über Zug bis ins hintere Zugertal.

Die App ist eine statische Seite im Ordner `docs/` und läuft über GitHub Pages. Sie ist
fürs Handy gebaut und lässt sich dort zum Startbildschirm hinzufügen.

## Wie gerechnet wird

- Für jede Terrasse steht in `docs/data/venues.json` eine Horizontlinie: für 720
  Himmelsrichtungen der Winkel, unter dem Berge, Häuser oder Bäume aufragen. Bis 600 m
  stammt sie aus dem 1-m-Oberflächenmodell, darüber hinaus bis 30 km aus dem Geländemodell.
- Die App rechnet den Sonnenstand im Browser und vergleicht ihn mit dieser Linie.
- Die Schattenfläche auf der Karte entsteht im Browser aus einem 8-m-Geländeraster
  (`docs/data/dem.png`), ohne Häuser und Bäume. Für Lech Dorf, Oberlech und Zug kommt beim
  Heranzoomen ein 2-m-Oberflächenraster dazu (`docs/data/fine.png`), das auch die Schatten von
  Häusern und Bäumen zeigt. Scharf gerechnet wird jeweils nur der sichtbare Kartenausschnitt.
- Der Terrassenpunkt jedes Lokals ist von Hand aus dem Luftbild gesetzt
  (`pipeline/venues.json`: OSM-Punkt plus Versatz in Metern nach Ost und Nord).

Nicht enthalten: Wetter, Sonnenschirme, Bauten nach dem Laserscan-Flug.

## Daten neu erzeugen

Braucht [uv](https://docs.astral.sh/uv/). Die Rohdaten (rund 400 MB) landen im Ordner
`data/`, der nicht im Repository liegt.

```sh
cd pipeline
W="--with rasterio --with numpy --with pyproj --with pillow"
uv run $W python fetch_dem.py         # Höhendaten rund um Lech
uv run $W python fetch_west.py        # 1-m-Streifen hinteres Zugertal
uv run $W python fetch_loipe_dtm.py   # 1-m-Gelände entlang der Loipe
uv run $W python compute.py           # schreibt docs/data/
```

Die Loipe kommt aus OpenStreetMap (`piste:type=nordic`) und wird als `data/loipe.json`
erwartet (Overpass-Abfrage mit `out geom tags`).

Ein Lokal ergänzen: Eintrag in `pipeline/venues.json` anlegen, mit `ortho_crops.py` und
`check_points.py` den Terrassenpunkt prüfen, dann `compute.py` laufen lassen.

## Lokal ansehen

```sh
python3 -m http.server 8000 --directory docs
```

## Quellen

- Höhendaten: Bundesamt für Eich- und Vermessungswesen (BEV), ALS-DOM und ALS-DGM,
  Stichtag 15.09.2024, CC BY 4.0
- Karte und Luftbild: basemap.at
- Lokale und Loipe: © OpenStreetMap-Mitwirkende, ODbL
- Kartenbibliothek: MapLibre GL JS (BSD-3-Clause)
