#!/usr/bin/env python3
"""Build data/data.js from the FuelWatch CSV + geocoded stations.json.

Outputs a single JS file exposing window.FUELWATCH_DATA, loadable via
<script> so the app works from file:// or any static server (avoids CORS).
"""
import csv
import json
import os
from datetime import date

CSV_PATH = "data/fuelwatch.csv"
STATIONS_PATH = "data/stations.json"
OUT_PATH = "data/data.js"
SOURCE_URL = "https://warsydprdstafuelwatch.blob.core.windows.net/historical-reports/FuelWatchRetail-09-2026.csv"

PRODUCT_ORDER = ["ULP", "PULP", "98 RON", "E85", "Diesel", "Brand Diesel", "LPG"]


def main():
    with open(STATIONS_PATH) as f:
        station_map = json.load(f)["stations"]

    by_key = {}
    stations_by_key = {}
    for k, meta in station_map.items():
        a, s = k.split(" | ", 1)
        stations_by_key[(a, s)] = meta

    price_by_key_date = {}
    brand_by_key = {}
    dates = set()
    products = set()

    with open(CSV_PATH, newline="") as f:
        for row in csv.DictReader(f):
            key = (row["ADDRESS"].strip().lower(), row["LOCATION"].strip().lower())
            d = row["PUBLISH_DATE"].strip()
            prod = row["PRODUCT_DESCRIPTION"].strip()
            price = float(row["PRODUCT_PRICE"].strip())
            dates.add(d)
            products.add(prod)
            price_by_key_date.setdefault(key, {}).setdefault(d, {})[prod] = price
            brand_by_key[key] = row["BRAND_DESCRIPTION"].strip()

    dates_sorted = sorted(dates, key=lambda x: (int(x[6:]), int(x[3:5]), int(x[0:2])))
    products_sorted = sorted(products, key=lambda p: PRODUCT_ORDER.index(p) if p in PRODUCT_ORDER else 99)

    stations = []
    for key in sorted(price_by_key_date, key=lambda k: k[1]):
        meta = stations_by_key.get(key, {})
        stations.append({
            "name": meta.get("name", ""),
            "brand": brand_by_key.get(key, ""),
            "addr": meta.get("address", key[0]),
            "suburb": meta.get("suburb", key[1]),
            "postcode": meta.get("postcode", ""),
            "display": meta.get("display_name", ""),
            "lat": meta.get("lat"),
            "lon": meta.get("lon"),
            "prices": price_by_key_date[key],
        })

    payload = {
        "source": SOURCE_URL,
        "generated": date.today().isoformat(),
        "products": products_sorted,
        "dates": dates_sorted,
        "stations": stations,
    }

    os.makedirs("data", exist_ok=True)
    with open(OUT_PATH, "w") as f:
        f.write("window.FUELWATCH_DATA = ")
        json.dump(payload, f, separators=(",", ":"))
        f.write(";\n")

    n_geocoded = sum(1 for s in stations if s["lat"] is not None)
    print(f"wrote {OUT_PATH}: {len(stations)} stations, {len(dates_sorted)} dates, "
          f"{len(products_sorted)} products, {n_geocoded} geocoded")


if __name__ == "__main__":
    main()