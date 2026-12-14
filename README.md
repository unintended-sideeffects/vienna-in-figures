# Vienna in Figures

Interaktive 3D-Karte der Wiener Bevölkerungsdichte: Säulen wachsen aus der Stadtkarte, eingefärbt von Weiß (keine Einwohner) bis Dunkelrot in zehn Dichteklassen. Mit Zeitleiste und Umschaltung auf eine klassische 2D-Karte.

- **Rendering:** [deck.gl](https://deck.gl) und [MapLibre GL](https://maplibre.org), als statische Seite ohne Build-Schritt (`docs/`)
- **Daten:** Python-Pipeline (`scripts/build_data.py`), Ausgabe als kleine JSON-Dateien in `docs/data/`
- **Hosting:** GitHub Pages, gratis, direkt aus dem Ordner `docs/`

## Ebenen

| Ebene | Einheiten | Jahre (Stichtag 1.1.) | Quelle |
|---|---|---|---|
| Bezirke | 23 | 1869–2001 Volkszählungen (Stichtag laut Zählung), ab 2002 jährlich | Stadt Wien (MA 23): [*Bevölkerung nach Geschlecht seit 1869 – Bezirke Wien*](https://www.wien.gv.at/data/ogd/ma23/vie-bez-pop-sex-stk-1869f.csv), auf heutige Bezirksgrenzen gerechnet |
| Zählbezirke | 250 | 2008–2026, jährlich | Stadt Wien (MA 23): *Bevölkerung nach Nationalität seit 2008 – Zählbezirke Wien* |
| Zählsprengel (Wiener Zählgebiete) | 1.368 | 2016, 2017, 2019, 2026 | Statistik Austria, INSPIRE *Bevölkerung nach Zählsprengel* |
| 100-m-Raster | 18.030 bewohnte Zellen | 2019, 2026 | Statistik Austria, INSPIRE *Bevölkerung nach 100m ETRS-LAEA Raster* |

Grenzen: WFS der Stadt Wien (`ZAEHLBEZIRKOGD`, `ZAEHLGEBIETOGD`, `BEZIRKSGRENZEOGD`). Alle Daten stehen unter CC BY 4.0. Gezählt werden Hauptwohnsitze zum Stichtag 1. Jänner; bei den Bezirken vor 2002 die Wohnbevölkerung der Volkszählungen.

### Woher die älteren Jahrgänge kommen

Statistik Austria bietet Zählsprengel und Raster nur für den aktuellen Stichtag als freien Download an. Die Stadt Wien (MA 23) veröffentlicht als Open Data nur Zählbezirke und Bezirke. Ältere Fassungen derselben Statistik-Austria-Downloads liegen im [Internet Archive](https://web.archive.org/). Die Pipeline lädt sie von dort (URLs in `ARCHIVED` in `scripts/build_data.py`):

| Archiv-Snapshot | Inhalt | Stichtag |
|---|---|---|
| 2016-11-15 (CSV) | Zählsprengel | 1.1.2016 |
| 2018-11-16 (CSV) | Zählsprengel | 1.1.2017 |
| 2019-11-17 (GML) | Zählsprengel und 100-m-Raster | 1.1.2019 |

Die CSV-Dateien enthalten kein Datum. Ihr Stichtag wird so belegt: Die Wien-Summe muss exakt mit der unabhängigen MA-23-Reihe übereinstimmen, die Pipeline bricht sonst ab. Das gilt für alle vier Zählsprengel-Jahre (1.840.226 / 1.867.582 / 1.897.491 / 2.040.914). Andere Jahrgänge (2018, 2020–2025) sind weder im Archiv noch kostenlos verfügbar.

**Hinweise zu den Daten**
- Die Wiener Zählgebiets-Codes werden so auf Statistik-Austria-Zählsprengel abgebildet: `ZGEB 06020` → `90601020`. Alle 2.040.914 Einwohner werden zugeordnet.
- Rasterzellen werden Wien über ihren Mittelpunkt zugeordnet. Die Summe weicht deshalb um 1 (2019) bzw. 22 Personen (2026) von der amtlichen Zahl ab.
- Pro Bezirk gibt es einen Zählbezirk-Code `xx99` („nicht zuordenbar“). Er hat keine Fläche und fehlt deshalb auf der Karte. 2008 waren das 1.090 Personen, 2026 niemand.

## Lokal starten

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/build_data.py   # lädt Rohdaten nach data/raw/ und schreibt docs/data/
python3 -m http.server 8765 --directory docs
```

## Veröffentlichen (GitHub Pages)

GitHub Pages liefert den Ordner `docs/` auf dem Branch `main` aus (*Settings → Pages → Deploy from a branch*, Ordner `/docs`). Jeder Push auf `main` aktualisiert die Seite.

Die Hintergrundkarte kommt von CARTO (© OpenStreetMap-Mitwirkende, © CARTO). Für nicht-kommerzielle Projekte ist sie frei nutzbar.

## Ideen für weitere Kennzahlen

Zu- und Abwanderung (*Wanderungsströme seit 2007 – Zählbezirke Wien*), Geburten und Sterbefälle, Einkommen (Lohnsteuerstatistik nach Bezirk), Immobilienpreise.
