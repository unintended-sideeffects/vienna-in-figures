# Vienna in Figures

Interaktive 3D-Karte der Wiener Bevölkerungsdichte: Säulen wachsen aus der Stadtkarte, mit Zeitleiste von 2008 bis 2026 und Umschaltung auf eine klassische 2D-Karte.

- **Rendering:** [deck.gl](https://deck.gl) und [MapLibre GL](https://maplibre.org), als statische Seite ohne Build-Schritt (`docs/`)
- **Daten:** Python-Pipeline (`scripts/build_data.py`), Ausgabe als kleine JSON-Dateien in `docs/data/`
- **Hosting:** GitHub Pages, gratis, direkt aus dem Ordner `docs/`

## Ebenen

| Ebene | Einheiten | Zeitraum | Quelle |
|---|---|---|---|
| Zählbezirke | 250 | 2008–2026, jährlich | Stadt Wien: *Bevölkerung nach Nationalität seit 2008 – Zählbezirke Wien* |
| Zählsprengel (Wiener Zählgebiete) | 1.368 | nur 1.1.2026 | Statistik Austria, INSPIRE *Bevölkerung nach Zählsprengel* |
| 100-m-Raster | 18.030 bewohnte Zellen | nur 1.1.2026 | Statistik Austria, INSPIRE *Bevölkerung nach 100m ETRS-LAEA Raster* |

Grenzen: WFS der Stadt Wien (`ZAEHLBEZIRKOGD`, `ZAEHLGEBIETOGD`, `BEZIRKSGRENZEOGD`). Alle Daten stehen unter CC BY 4.0. Gezählt werden Hauptwohnsitze zum Stichtag 1. Jänner.

Für Zählsprengel und Raster bietet Statistik Austria nur den aktuellen Stichtag als freien Download an. Ältere Jahrgänge sind dort kostenpflichtig. Deshalb hat nur die Zählbezirk-Ebene eine Zeitleiste.

**Hinweise zu den Daten**
- Die Wiener Zählgebiets-Codes werden so auf Statistik-Austria-Zählsprengel abgebildet: `ZGEB 06020` → `90601020`. Alle 2.040.914 Einwohner werden zugeordnet.
- Rasterzellen werden Wien über ihren Mittelpunkt zugeordnet. Die Summe weicht deshalb um 22 Personen von der amtlichen Zahl ab.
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
