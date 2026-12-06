#!/usr/bin/env python3
"""
Servidor local de desarrollo sin dependencias externas (solo Python 3 estándar).
Sirve los archivos estáticos de ./public y emula exactamente /api/gasolineras.

Uso:
    python dev_server.py
    (Abre http://localhost:8080 en el navegador)
"""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, urlopen
import json
import math
import os
import re
import time

PORT = int(os.environ.get("PORT", "8080"))
PUBLIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

UPSTREAM_URLS = [
    "https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres/",
    "https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/",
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

CACHE_TTL_SEC = 15 * 60
_cache = {"data": None, "at": 0.0}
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


def get_dataset():
    now = time.time()
    if _cache["data"] is not None and (now - _cache["at"]) < CACHE_TTL_SEC:
        return _cache["data"]

    last_err = None
    for url in UPSTREAM_URLS:
        try:
            req = Request(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0 (compatible; GasolinerasPWA/1.0)",
                    "Accept": "application/json",
                },
            )
            with urlopen(req, timeout=20) as resp:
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
            _cache["data"] = dataset
            _cache["at"] = now
            return dataset
        except Exception as exc:
            last_err = exc

    if _cache["data"] is not None:
        return {**_cache["data"], "stale": True}

    raise RuntimeError(str(last_err or "No se pudo consultar el Ministerio"))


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
            dataset = get_dataset()
            lat_delta = radius_km / 111.0
            lon_delta = radius_km / (111.0 * max(0.2, math.cos(math.radians(lat))))

            matched = []
            for s in dataset["stations"]:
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
                    "updatedAt": dataset["updatedAt"],
                    "source": dataset["source"],
                    "stale": dataset["stale"],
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
