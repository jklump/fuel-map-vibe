#!/usr/bin/env python3
"""Geocode unique FuelWatch stations (ADDRESS + LOCATION) via Nominatim.

Throttled (1 req/sec), resumable, writes ./data/stations.json
"""
import csv
import json
import os
import sys
import time
import urllib.parse
import urllib.request

USER_AGENT = "fuelwatch-price-map/1.0 (personal project)"
BASE = "https://nominatim.openstreetmap.org/search"

CSV_PATH = "data/fuelwatch.csv"
OUT_PATH = "data/stations.json"


def load_unique(limit=None):
    stations = {}
    with open(CSV_PATH, newline="") as f:
        for row in csv.DictReader(f):
            key = (row["ADDRESS"].strip().lower(), row["LOCATION"].strip().lower())
            if key not in stations:
                stations[key] = {
                    "address": row["ADDRESS"].strip(),
                    "suburb": row["LOCATION"].strip(),
                    "postcode": row["POSTCODE"].strip(),
                    "name": row["TRADING_NAME"].strip(),
                }
                if limit and len(stations) >= limit:
                    break
    return stations


def load_cache():
    if os.path.exists(OUT_PATH):
        with open(OUT_PATH) as f:
            return json.load(f)
    return {"stations": {}}


def geocode(key):
    st = key[0].split(",")[0]  # strip e.g. "Lot 10 Calwynyardah-Noonkanbah Rd" -> keep full
    address, suburb = key
    q = f"{st}, {suburb}, Western Australia, Australia"
    url = BASE + "?" + urllib.parse.urlencode(
        {"q": q, "format": "json", "limit": "1", "countrycodes": "au"}
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode())
    if data:
        hit = data[0]
        return {
            "lat": float(hit["lat"]),
            "lon": float(hit["lon"]),
            "display_name": hit.get("display_name", ""),
            "query": q,
        }
    return {"lat": None, "lon": None, "display_name": "", "query": q}


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else None
    cache = load_cache()
    stations = load_unique(limit)
    done = 0
    failed = 0
    for key, meta in stations.items():
        k = f"{key[0]} | {key[1]}"
        if k in cache["stations"]:
            done += 1
            continue
        res = geocode(key)
        cache["stations"][k] = {**meta, **res}
        done += 1
        if res["lat"] is None:
            failed += 1
        print(f"{done}/{len(stations)} {k} -> {res['lat']},{res['lon']} {res['display_name'][:60]}",
              flush=True)
        with open(OUT_PATH, "w") as f:
            json.dump(cache, f, indent=1)
        time.sleep(1.05)
    print(f"DONE. total={len(stations)} cached={len(cache['stations'])} failed={failed}")


if __name__ == "__main__":
    main()