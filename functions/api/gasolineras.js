const UPSTREAM_URLS = [
  'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres/',
  'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/',
];

const FUELS = {
  g95: { field: 'Precio Gasolina 95 E5', label: 'Gasolina 95 E5' },
  diesel: { field: 'Precio Gasoleo A', label: 'Diésel (Gasóleo A)' },
  g98: { field: 'Precio Gasolina 98 E5', label: 'Gasolina 98 E5' },
  diesel_plus: { field: 'Precio Gasoleo Premium', label: 'Diésel Premium' },
  glp: { field: 'Precio Gases licuados del petróleo', label: 'GLP (Autogás)' },
  adblue: { field: 'Precio Adblue', label: 'AdBlue' },
  gnc: { field: 'Precio Gas Natural Comprimido', label: 'GNC' },
};

const CACHE_TTL_MS = 15 * 60 * 1000;
let cachedDataset = null;
let cachedAt = 0;

function parseSpanishFloat(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const num = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(num) ? num : null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeStations(rawList) {
  const result = [];
  for (const s of rawList) {
    if (s['Tipo Venta'] && s['Tipo Venta'] !== 'P') continue;

    const lat = parseSpanishFloat(s['Latitud']);
    const lon = parseSpanishFloat(s['Longitud (WGS84)']);
    if (lat === null || lon === null) continue;

    const prices = {};
    for (const [key, cfg] of Object.entries(FUELS)) {
      prices[key] = parseSpanishFloat(s[cfg.field]);
    }

    const schedule = (s['Horario'] || '').trim();
    const is24h = /24\s*H/i.test(schedule);

    result.push({
      id: s['IDEESS'] || '',
      name: (s['Rótulo'] || 'Gasolinera').trim(),
      address: (s['Dirección'] || '').trim(),
      locality: (s['Localidad'] || '').trim(),
      municipality: (s['Municipio'] || '').trim(),
      province: (s['Provincia'] || '').trim(),
      cp: (s['C.P.'] || '').trim(),
      schedule,
      is24h,
      margin: (s['Margen'] || '').trim(),
      lat,
      lon,
      prices,
    });
  }
  return result;
}

async function getDataset() {
  const now = Date.now();
  if (cachedDataset && now - cachedAt < CACHE_TTL_MS) {
    return cachedDataset;
  }

  let lastError = null;
  for (const url of UPSTREAM_URLS) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; GasolinerasPWA/1.0)',
          Accept: 'application/json',
        },
        cf: { cacheTtl: 900, cacheEverything: true },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
      }

      const data = await response.json();
      if (!Array.isArray(data?.ListaEESSPrecio)) {
        throw new Error('Formato inesperado en respuesta del Ministerio');
      }

      cachedDataset = {
        updatedAt: data.Fecha || '',
        source: new URL(url).hostname,
        stations: normalizeStations(data.ListaEESSPrecio),
      };
      cachedAt = now;
      return cachedDataset;
    } catch (err) {
      lastError = err;
    }
  }

  if (cachedDataset) {
    return { ...cachedDataset, stale: true };
  }

  throw lastError || new Error('No se pudieron obtener los precios oficiales');
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      ...extraHeaders,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    },
  });
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const lat = Number.parseFloat(url.searchParams.get('lat'));
  const lon = Number.parseFloat(url.searchParams.get('lon'));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return jsonResponse({ error: 'Parámetros lat y lon obligatorios y numéricos.' }, 400);
  }

  const fuelParam = url.searchParams.get('fuel');
  const fuel = FUELS[fuelParam] ? fuelParam : 'g95';
  const radiusKm = Math.min(50, Math.max(0.5, Number.parseFloat(url.searchParams.get('radius')) || 10));
  const sort = url.searchParams.get('sort') === 'distance' ? 'distance' : 'price';
  const only24h = url.searchParams.get('only24h') === '1' || url.searchParams.get('only24h') === 'true';
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit'), 10) || 60));

  try {
    const dataset = await getDataset();

    const latDelta = radiusKm / 111.0;
    const lonDelta = radiusKm / (111.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));

    const matched = [];
    for (const s of dataset.stations) {
      const price = s.prices[fuel];
      if (price === null || price <= 0) continue;
      if (only24h && !s.is24h) continue;
      if (Math.abs(s.lat - lat) > latDelta || Math.abs(s.lon - lon) > lonDelta) continue;

      const distanceKm = haversineKm(lat, lon, s.lat, s.lon);
      if (distanceKm > radiusKm) continue;

      matched.push({
        ...s,
        distanceKm: Math.round(distanceKm * 100) / 100,
        price,
      });
    }

    if (sort === 'distance') {
      matched.sort((a, b) => a.distanceKm - b.distanceKm || a.price - b.price);
    } else {
      matched.sort((a, b) => a.price - b.price || a.distanceKm - b.distanceKm);
    }

    const totalCount = matched.length;
    let minPrice = null;
    let maxPrice = null;
    let avgPrice = null;

    if (totalCount > 0) {
      let sum = 0;
      minPrice = matched[0].price;
      maxPrice = matched[0].price;
      for (const s of matched) {
        if (s.price < minPrice) minPrice = s.price;
        if (s.price > maxPrice) maxPrice = s.price;
        sum += s.price;
      }
      avgPrice = Math.round((sum / totalCount) * 1000) / 1000;
    }

    return jsonResponse(
      {
        updatedAt: dataset.updatedAt,
        source: dataset.source,
        stale: Boolean(dataset.stale),
        fuel,
        fuelLabel: FUELS[fuel].label,
        radiusKm,
        center: { lat, lon },
        stats: {
          count: totalCount,
          minPrice,
          avgPrice,
          maxPrice,
        },
        stations: matched.slice(0, limit),
      },
      200,
      { 'Cache-Control': 'public, max-age=600, stale-while-revalidate=1200' }
    );
  } catch (err) {
    return jsonResponse(
      {
        error: 'Error al consultar el Ministerio de Transición Ecológica.',
        details: err.message,
      },
      502
    );
  }
}
