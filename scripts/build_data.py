"""Build the web data for vienna-in-figures.

Sources (all Open Government Data, CC BY 4.0):
  * Stadt Wien – "Bevölkerung nach Nationalität seit 2008 – Zählbezirke Wien"
    https://www.wien.gv.at/gogv/l9ogdviezbzpopsexagr3stknatgeo22008f
  * Stadt Wien – WFS boundaries (Zählbezirke, Zählgebiete, Bezirke)
    https://data.wien.gv.at/daten/geo
  * Statistik Austria – INSPIRE "Bevölkerung nach Zählsprengel" and
    "Bevölkerung nach 100m ETRS-LAEA Raster" (Stichtag 1.1. of the current year)
    https://www.statistik.at/gs-inspire/www/inspire2/download/download-service.xml

Run:  .venv/bin/python scripts/build_data.py
Output: docs/data/*.json (small, committed, served by the static site)
"""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
import requests
import shapely
from pyproj import Transformer
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "docs" / "data"

WFS = (
    "https://data.wien.gv.at/daten/geo?service=WFS&request=GetFeature&version=1.1.0"
    "&typeName=ogdwien:{layer}&srsName=EPSG:4326&outputFormat=json"
)
SOURCES = {
    "wien/pop_zbez.csv": "https://www.wien.gv.at/gogv/l9ogdviezbzpopsexagr3stknatgeo22008f",
    "wien/names_zbez.csv": "https://www.wien.gv.at/gogv/l9ogdnamenzbez",
    "wien/zbez.geojson": WFS.format(layer="ZAEHLBEZIRKOGD"),
    "wien/zgeb.geojson": WFS.format(layer="ZAEHLGEBIETOGD"),
    "wien/bez.geojson": WFS.format(layer="BEZIRKSGRENZEOGD"),
}
INSPIRE = "https://www.statistik.at/gs-inspire/www/inspire2/download/daten/{}-302c-11e3-beb4-0000c1ab0db6.zip"
INSPIRE_FILES = {
    "zsp": "pd_popreg_zsp_7767c34f",
    "raster": "pd_popreg_100m_7767c33f",
}

SIMPLIFY_DEG = 0.00004  # ~3–4 m, invisible at city scale, shrinks files a lot
COORD_DECIMALS = 5


# --------------------------------------------------------------------------- io
def fetch(rel: str, url: str) -> Path:
    path = RAW / rel
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"download {url}")
        r = requests.get(url, timeout=600)
        r.raise_for_status()
        path.write_bytes(r.content)
    return path


def fetch_inspire(name: str) -> Path:
    folder = RAW / name
    gml = next(folder.glob("*.gml"), None) if folder.exists() else None
    if gml is None:
        print(f"download {name}")
        r = requests.get(INSPIRE.format(name), timeout=900)
        r.raise_for_status()
        zipfile.ZipFile(io.BytesIO(r.content)).extractall(folder)
        gml = next(folder.glob("*.gml"))
    return gml


def write_json(name: str, obj) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / name
    path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"wrote {path.relative_to(ROOT)}  ({path.stat().st_size / 1024:.0f} KB)")


def round_coords(geom):
    def r(c):
        if isinstance(c[0], (int, float)):
            return [round(c[0], COORD_DECIMALS), round(c[1], COORD_DECIMALS)]
        return [r(x) for x in c]

    g = mapping(geom)
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def clean(geom):
    return geom.simplify(SIMPLIFY_DEG, preserve_topology=True)


# ------------------------------------------------------------ INSPIRE parsing
VALUE_RE = re.compile(r"<pd:StatisticalValue>(.*?)</pd:StatisticalValue>", re.S)
NUM_RE = re.compile(r"<pd:value>(\d+)</pd:value>")
SPATIAL_RE = re.compile(r'<pd:spatial xlink:href="[^"]*?(?:AreaStatisticalUnit|StatisticalGridCell)/(\w+)')
TYPE_RE = re.compile(r"<pd:type ")
DATE_RE = re.compile(r"<base:versionId>(\d{4}-\d{2}-\d{2})</base:versionId>")


def parse_inspire_totals(gml: Path) -> tuple[str, dict[str, int]]:
    """Return (reference date, {spatial unit id: total population}).

    The files also contain breakdowns by sex and 5-year age groups; those
    values carry a <pd:type> element. Totals are the values without one.
    """
    text = gml.read_text(encoding="utf-8")
    date = DATE_RE.search(text).group(1)
    totals: dict[str, int] = {}
    for block in VALUE_RE.findall(text):
        if TYPE_RE.search(block):
            continue
        totals[SPATIAL_RE.search(block).group(1)] = int(NUM_RE.search(block).group(1))
    return date, totals


# --------------------------------------------------------------- Zählbezirke
def build_zaehlbezirke(vienna_names: dict[str, str]):
    rows = list(csv.reader(fetch("wien/pop_zbez.csv", SOURCES["wien/pop_zbez.csv"]).open(encoding="utf-8"), delimiter=";"))
    header = rows[1]
    idx = {k: header.index(k) for k in ("SUB_DISTRICT_CODE", "REF_YEAR", "AUT", "FOR")}
    pop: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for r in rows[2:]:
        n = int(r[idx["AUT"]] or 0) + int(r[idx["FOR"]] or 0)
        pop[r[idx["SUB_DISTRICT_CODE"]]][int(r[idx["REF_YEAR"]])] += n
    years = sorted({y for v in pop.values() for y in v})

    features = []
    for f in json.loads(fetch("wien/zbez.geojson", SOURCES["wien/zbez.geojson"]).read_text())["features"]:
        p = f["properties"]
        code = "9" + p["ZBEZ"]
        area_km2 = p["FLAECHE"] / 1e6
        series = [pop[code].get(y, 0) for y in years]
        features.append({
            "type": "Feature",
            "geometry": round_coords(clean(shape(f["geometry"]))),
            "properties": {
                "id": p["ZBEZ"],
                "name": vienna_names.get(code, p["ZBEZ"]),
                "bezirk": p["BEZNR"],
                "area_km2": round(area_km2, 4),
                "pop": series,
            },
        })
    unassigned = {c: dict(v) for c, v in pop.items() if c.endswith("99")}
    print(f"Zählbezirke: {len(features)} features, years {years[0]}–{years[-1]}; "
          f"'nicht zuordenbar' codes (not mapped): {len(unassigned)}")
    return {"type": "FeatureCollection", "years": years, "features": features}


# --------------------------------------------------------------- Zählsprengel
def build_zaehlsprengel(vienna_names: dict[str, str]):
    date, totals = parse_inspire_totals(fetch_inspire(INSPIRE_FILES["zsp"]))
    year = int(date[:4])
    features, missing = [], 0
    for f in json.loads(fetch("wien/zgeb.geojson", SOURCES["wien/zgeb.geojson"]).read_text())["features"]:
        p = f["properties"]
        zgeb = p["ZGEB"]  # e.g. "06020" = Bezirk 06, Zählbezirk 02, Zählgebiet 0
        zsp = f"9{zgeb[:2]}01{zgeb[2:]}"  # Statistik Austria: GKZ 906 01 + 020
        n = totals.get(zsp)
        if n is None:
            missing += 1
            n = 0
        features.append({
            "type": "Feature",
            "geometry": round_coords(clean(shape(f["geometry"]))),
            "properties": {
                "id": zgeb,
                "name": vienna_names.get("9" + p["ZBEZ"], ""),
                "bezirk": p["BEZNR"],
                "area_km2": round(p["FLAECHE"] / 1e6, 5),
                "pop": [n],
            },
        })
    vienna_sum = sum(v for k, v in totals.items() if k.startswith("9"))
    mapped = sum(f["properties"]["pop"][0] for f in features)
    print(f"Zählsprengel: {len(features)} features, Stichtag {date}, "
          f"{missing} without value, mapped {mapped:,} of {vienna_sum:,} Vienna residents")
    return {"type": "FeatureCollection", "years": [year], "date": date, "features": features}


# ------------------------------------------------------------------- Raster
CELL_RE = re.compile(r"N(\d+)E(\d+)")


def build_raster(city):
    date, totals = parse_inspire_totals(fetch_inspire(INSPIRE_FILES["raster"]))
    to3035 = Transformer.from_crs(4326, 3035, always_xy=True)
    to4326 = Transformer.from_crs(3035, 4326, always_xy=True)
    # project the city polygon to LAEA (the grid's CRS) for exact cell tests
    city3035 = shapely.transform(city, lambda xy: np.column_stack(to3035.transform(xy[:, 0], xy[:, 1])))
    minx, miny, maxx, maxy = city3035.bounds
    pcity = prep(city3035)

    cells = []
    for cid, n in totals.items():
        m = CELL_RE.search(cid)
        north, east = int(m.group(1)), int(m.group(2))  # lower-left corner, metres
        if not (minx - 100 <= east <= maxx and miny - 100 <= north <= maxy):
            continue
        cell = box(east, north, east + 100, north + 100)
        if not pcity.intersects(cell):
            continue
        # keep cells whose centre lies in Vienna (avoids double counting at the border)
        if not city3035.contains(cell.centroid):
            continue
        lon, lat = to4326.transform(east + 50, north + 50)
        cells.append([round(lon, 6), round(lat, 6), n])
    total = sum(c[2] for c in cells)
    print(f"Raster 100m: {len(cells)} populated cells in Vienna, {total:,} residents, Stichtag {date}")
    return {"date": date, "year": int(date[:4]), "cell_m": 100, "cells": cells}


# --------------------------------------------------------------------- main
def main():
    names = {}
    with fetch("wien/names_zbez.csv", SOURCES["wien/names_zbez.csv"]).open(encoding="utf-8-sig") as fh:
        for r in csv.DictReader(fh, delimiter=";"):
            names[r["SUB_DISTRICT_CODE_VIE"]] = r["NAME_VIE"]

    bez = json.loads(fetch("wien/bez.geojson", SOURCES["wien/bez.geojson"]).read_text())
    bez_shapes = [shape(f["geometry"]) for f in bez["features"]]
    city = unary_union(bez_shapes)

    write_json("zaehlbezirke.json", build_zaehlbezirke(names))
    write_json("zaehlsprengel.json", build_zaehlsprengel(names))
    write_json("raster100m.json", build_raster(city))
    write_json("bezirke.json", {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "geometry": round_coords(clean(shape(f["geometry"]))),
             "properties": {"bezirk": f["properties"]["BEZNR"], "name": f["properties"]["NAMEK"]}}
            for f in bez["features"]
        ],
    })


if __name__ == "__main__":
    main()
