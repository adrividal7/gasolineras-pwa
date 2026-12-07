#!/usr/bin/env python3
"""
Servidor local de desarrollo sin dependencias externas (solo Python 3 estándar).
Sirve los archivos estáticos de ./public y emula exactamente /api/gasolineras
con detección automática de provincia (FiltroProvincia) y caché por provincia.

Uso:
    python dev_server.py
    (Abre http://localhost:8080 en el navegador)
"""

from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, urlopen
import json
import math
import os
import re
import threading
import time

PORT = int(os.environ.get("PORT", "8080"))
PUBLIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

UPSTREAM_BASES = [
    "https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres",
    "https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres",
]

FUELS = {
    "g95": ("Precio Gasolina 95 E5", "Gasolina 95 E5"),
    "diesel": ("Precio Gasoleo A", "Diésel (Gasóleo A)"),
    "g98": ("Precio Gasolina 98 E5", "Gasolina 98 E5"),
    "diesel_plus": ("Precio Gasoleo Premium", "Diésel Premium"),
    "glp": ("Precio Gases licuados del petróleo", "GLP (Autogás)"),
    "adblue": ("Precio Adblue", "AdBlue"),
    "gnc": ("Precio Gas Natural Comprimido", "GNC"),
}

PROVINCE_BOUNDS = {
    "01": (42.461, 43.179, -3.153, -2.282),
    "02": (38.121, 39.397, -2.781, -0.913),
    "03": (37.83, 38.888, -1.077, 0.216),
    "04": (36.68, 37.89, -3.034, -1.634),
    "05": (40.11, 41.162, -5.547, -4.303),
    "06": (37.999, 39.394, -7.198, -4.917),
    "07": (38.678, 40.038, 1.268, 4.302),
    "08": (41.171, 42.275, 1.369, 2.785),
    "09": (41.544, 43.197, -4.275, -2.666),
    "10": (39.103, 40.415, -7.328, -5.168),
    "11": (35.989, 36.964, -6.463, -5.134),
    "12": (39.71, 40.694, -0.734, 0.505),
    "13": (38.401, 39.49, -5.003, -2.662),
    "14": (37.197, 38.603, -5.473, -4.07),
    "15": (42.524, 43.762, -9.295, -7.815),
    "16": (39.295, 40.481, -3.113, -1.243),
    "17": (41.646, 42.493, 1.892, 3.306),
    "18": (36.669, 38.013, -4.315, -2.303),
    "19": (40.268, 41.244, -3.485, -1.653),
    "20": (42.919, 43.386, -2.565, -1.723),
    "21": (36.99, 38.168, -7.44, -6.191),
    "22": (41.383, 42.804, -0.817, 0.762),
    "23": (37.382, 38.445, -4.291, -2.527),
    "24": (42.046, 43.044, -6.952, -4.949),
    "25": (41.335, 42.862, 0.363, 1.876),
    "26": (41.953, 42.605, -3.043, -1.696),
    "27": (42.444, 43.717, -7.96, -6.988),
    "28": (39.991, 41.165, -4.506, -3.082),
    "29": (36.303, 37.298, -5.355, -3.846),
    "30": (37.359, 38.65, -2.003, -0.678),
    "31": (41.897, 43.339, -2.404, -0.909),
    "32": (41.795, 42.543, -8.276, -6.949),
    "33": (43.008, 43.638, -7.179, -4.527),
    "34": (41.756, 42.925, -4.996, -4.046),
    "35": (27.723, 29.179, -15.826, -13.435),
    "36": (41.881, 42.823, -8.914, -7.912),
    "37": (40.311, 41.266, -6.855, -5.171),
    "38": (27.675, 28.862, -18.042, -16.179),
    "39": (42.775, 43.515, -4.636, -3.125),
    "40": (40.683, 41.47, -4.729, -3.354),
    "41": (36.823, 38.12, -6.354, -4.648),
    "42": (41.139, 42.058, -3.223, -1.896),
    "43": (40.503, 41.569, 0.254, 1.654),
    "44": (40.033, 41.25, -1.682, 0.245),
    "45": (39.324, 40.275, -5.363, -2.96),
    "46": (38.706, 40.157, -1.467, -0.043),
    "47": (41.15, 42.191, -5.361, -4.084),
    "48": (42.957, 43.45, -3.386, -2.466),
    "49": (41.141, 42.119, -6.868, -5.288),
    "50": (41.087, 42.521, -2.153, 0.281),
    "51": (35.849, 35.925, -5.367, -5.271),
    "52": (35.24, 35.327, -2.978, -2.905),
}

CACHE_TTL_SEC = 15 * 60
_province_cache = {}
_cache_lock = threading.Lock()
_re_24h = re.compile(r"24\s*H", re.IGNORECASE)


def parse_spanish_float(val):
    if not isinstance(val, str) or not val.strip():
        return None
    try:
        return float(val.replace(",", "."))
    except ValueError:
        return None


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def find_matching_provinces(lat, lon, lat_delta, lon_delta):
    min_lat, max_lat = lat - lat_delta, lat + lat_delta
    min_lon, max_lon = lon - lon_delta, lon + lon_delta
    return [
        pid
        for pid, (p_min_lat, p_max_lat, p_min_lon, p_max_lon) in PROVINCE_BOUNDS.items()
        if max_lat >= p_min_lat and min_lat <= p_max_lat and max_lon >= p_min_lon and min_lon <= p_max_lon
    ]


def fetch_province_dataset(pid):
    now = time.time()
    with _cache_lock:
        cached = _province_cache.get(pid)
        if cached and (now - cached["at"]) < CACHE_TTL_SEC:
            return cached["data"]

    last_err = None
    for base in UPSTREAM_BASES:
        url = f"{base}/FiltroProvincia/{pid}"
        try:
            req = Request(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0 (compatible; GasolinerasPWA/1.1)",
                    "Accept": "application/json",
                },
            )
            with urlopen(req, timeout=16) as resp:
                raw = json.loads(resp.read().decode("utf-8"))

            raw_list = raw.get("ListaEESSPrecio", [])
            stations = []
            for s in raw_list:
                if s.get("Tipo Venta") and s.get("Tipo Venta") != "P":
                    continue
                lat = parse_spanish_float(s.get("Latitud"))
                lon = parse_spanish_float(s.get("Longitud (WGS84)"))
                if lat is None or lon is None:
                    continue

                prices = {k: parse_spanish_float(s.get(field)) for k, (field, _) in FUELS.items()}
                schedule = (s.get("Horario") or "").strip()

                stations.append(
                    {
                        "id": s.get("IDEESS", ""),
                        "name": (s.get("Rótulo") or "Gasolinera").strip(),
                        "address": (s.get("Dirección") or "").strip(),
                        "locality": (s.get("Localidad") or "").strip(),
                        "municipality": (s.get("Municipio") or "").strip(),
                        "province": (s.get("Provincia") or "").strip(),
                        "cp": (s.get("C.P.") or "").strip(),
                        "schedule": schedule,
                        "is24h": bool(_re_24h.search(schedule)),
                        "margin": (s.get("Margen") or "").strip(),
                        "lat": lat,
                        "lon": lon,
                        "prices": prices,
                    }
                )

            dataset = {
                "updatedAt": raw.get("Fecha", ""),
                "source": urlparse(url).hostname,
                "stale": False,
                "stations": stations,
            }
            with _cache_lock:
                _province_cache[pid] = {"data": dataset, "at": time.time()}
            return dataset
        except Exception as exc:
            last_err = exc

    if cached:
        return {**cached["data"], "stale": True}

    raise RuntimeError(str(last_err or f"No se pudo consultar la provincia {pid}"))


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def end_headers(self):
        if self.path == "/sw.js":
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/gasolineras":
            self._handle_api(parse_qs(parsed.query))
            return
        super().do_GET()

    def _handle_api(self, qs):
        try:
            lat = float(qs.get("lat", [""])[0])
            lon = float(qs.get("lon", [""])[0])
        except ValueError:
            self._send_json({"error": "Parámetros lat y lon obligatorios y numéricos."}, 400)
            return

        fuel = qs.get("fuel", ["g95"])[0]
        if fuel not in FUELS:
            fuel = "g95"

        try:
            radius_km = min(50.0, max(0.5, float(qs.get("radius", ["10"])[0])))
        except ValueError:
            radius_km = 10.0

        sort = "distance" if qs.get("sort", ["price"])[0] == "distance" else "price"
        only24h = qs.get("only24h", ["0"])[0] in ("1", "true")

        try:
            limit = min(100, max(1, int(qs.get("limit", ["60"])[0])))
        except ValueError:
            limit = 60

        try:
            lat_delta = radius_km / 111.0
            lon_delta = radius_km / (111.0 * max(0.2, math.cos(math.radians(lat))))
            province_ids = find_matching_provinces(lat, lon, lat_delta, lon_delta)

            if not province_ids:
                self._send_json(
                    {
                        "updatedAt": "",
                        "source": "none",
                        "stale": False,
                        "provinces": [],
                        "fuel": fuel,
                        "fuelLabel": FUELS[fuel][1],
                        "radiusKm": radius_km,
                        "center": {"lat": lat, "lon": lon},
                        "stats": {"count": 0, "minPrice": None, "avgPrice": None, "maxPrice": None},
                        "stations": [],
                    }
                )
                return

            with ThreadPoolExecutor(max_workers=min(4, len(province_ids))) as pool:
                datasets = list(pool.map(fetch_province_dataset, province_ids))

            seen_ids = set()
            matched = []
            updated_at = ""
            source = ""
            stale = False

            for ds in datasets:
                if ds["updatedAt"] and not updated_at:
                    updated_at = ds["updatedAt"]
                if ds["source"] and not source:
                    source = ds["source"]
                if ds["stale"]:
                    stale = True

                for s in ds["stations"]:
                    sid = s["id"]
                    if sid and sid in seen_ids:
                        continue
                    price = s["prices"].get(fuel)
                    if price is None or price <= 0:
                        continue
                    if only24h and not s["is24h"]:
                        continue
                    if abs(s["lat"] - lat) > lat_delta or abs(s["lon"] - lon) > lon_delta:
                        continue
                    dist = haversine_km(lat, lon, s["lat"], s["lon"])
                    if dist > radius_km:
                        continue
                    if sid:
                        seen_ids.add(sid)
                    matched.append({**s, "distanceKm": round(dist, 2), "price": price})

            if sort == "distance":
                matched.sort(key=lambda x: (x["distanceKm"], x["price"]))
            else:
                matched.sort(key=lambda x: (x["price"], x["distanceKm"]))

            count = len(matched)
            if count > 0:
                prices_only = [x["price"] for x in matched]
                stats = {
                    "count": count,
                    "minPrice": min(prices_only),
                    "avgPrice": round(sum(prices_only) / count, 3),
                    "maxPrice": max(prices_only),
                }
            else:
                stats = {"count": 0, "minPrice": None, "avgPrice": None, "maxPrice": None}

            self._send_json(
                {
                    "updatedAt": updated_at,
                    "source": source,
                    "stale": stale,
                    "provinces": province_ids,
                    "fuel": fuel,
                    "fuelLabel": FUELS[fuel][1],
                    "radiusKm": radius_km,
                    "center": {"lat": lat, "lon": lon},
                    "stats": stats,
                    "stations": matched[:limit],
                }
            )
        except Exception as exc:
            self._send_json(
                {
                    "error": "Error al consultar el Ministerio de Transición Ecológica.",
                    "details": str(exc),
                },
                502,
            )


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Gasolineras PWA activa en http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
