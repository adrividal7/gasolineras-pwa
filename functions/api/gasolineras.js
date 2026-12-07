const UPSTREAM_BASES = [
  'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres',
  'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres',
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

const PROVINCE_BOUNDS = {
  '01': [42.461, 43.179, -3.153, -2.282],
  '02': [38.121, 39.397, -2.781, -0.913],
  '03': [37.83, 38.888, -1.077, 0.216],
  '04': [36.68, 37.89, -3.034, -1.634],
  '05': [40.11, 41.162, -5.547, -4.303],
  '06': [37.999, 39.394, -7.198, -4.917],
  '07': [38.678, 40.038, 1.268, 4.302],
  '08': [41.171, 42.275, 1.369, 2.785],
  '09': [41.544, 43.197, -4.275, -2.666],
  '10': [39.103, 40.415, -7.328, -5.168],
  '11': [35.989, 36.964, -6.463, -5.134],
  '12': [39.71, 40.694, -0.734, 0.505],
  '13': [38.401, 39.49, -5.003, -2.662],
  '14': [37.197, 38.603, -5.473, -4.07],
  '15': [42.524, 43.762, -9.295, -7.815],
  '16': [39.295, 40.481, -3.113, -1.243],
  '17': [41.646, 42.493, 1.892, 3.306],
  '18': [36.669, 38.013, -4.315, -2.303],
  '19': [40.268, 41.244, -3.485, -1.653],
  '20': [42.919, 43.386, -2.565, -1.723],
  '21': [36.99, 38.168, -7.44, -6.191],
  '22': [41.383, 42.804, -0.817, 0.762],
  '23': [37.382, 38.445, -4.291, -2.527],
  '24': [42.046, 43.044, -6.952, -4.949],
  '25': [41.335, 42.862, 0.363, 1.876],
  '26': [41.953, 42.605, -3.043, -1.696],
  '27': [42.444, 43.717, -7.96, -6.988],
  '28': [39.991, 41.165, -4.506, -3.082],
  '29': [36.303, 37.298, -5.355, -3.846],
  '30': [37.359, 38.65, -2.003, -0.678],
  '31': [41.897, 43.339, -2.404, -0.909],
  '32': [41.795, 42.543, -8.276, -6.949],
  '33': [43.008, 43.638, -7.179, -4.527],
  '34': [41.756, 42.925, -4.996, -4.046],
  '35': [27.723, 29.179, -15.826, -13.435],
  '36': [41.881, 42.823, -8.914, -7.912],
  '37': [40.311, 41.266, -6.855, -5.171],
  '38': [27.675, 28.862, -18.042, -16.179],
  '39': [42.775, 43.515, -4.636, -3.125],
  '40': [40.683, 41.47, -4.729, -3.354],
  '41': [36.823, 38.12, -6.354, -4.648],
  '42': [41.139, 42.058, -3.223, -1.896],
  '43': [40.503, 41.569, 0.254, 1.654],
  '44': [40.033, 41.25, -1.682, 0.245],
  '45': [39.324, 40.275, -5.363, -2.96],
  '46': [38.706, 40.157, -1.467, -0.043],
  '47': [41.15, 42.191, -5.361, -4.084],
  '48': [42.957, 43.45, -3.386, -2.466],
  '49': [41.141, 42.119, -6.868, -5.288],
  '50': [41.087, 42.521, -2.153, 0.281],
  '51': [35.849, 35.925, -5.367, -5.271],
  '52': [35.24, 35.327, -2.978, -2.905],
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const provinceCache = new Map();
const inFlight = new Map();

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

function findMatchingProvinces(lat, lon, latDelta, lonDelta) {
  const minLat = lat - latDelta;
  const maxLat = lat + latDelta;
  const minLon = lon - lonDelta;
  const maxLon = lon + lonDelta;

  const matched = [];
  for (const [pid, [pMinLat, pMaxLat, pMinLon, pMaxLon]] of Object.entries(PROVINCE_BOUNDS)) {
    if (maxLat >= pMinLat && minLat <= pMaxLat && maxLon >= pMinLon && minLon <= pMaxLon) {
      matched.push(pid);
    }
  }
  return matched;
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

async function fetchProvinceDataset(pid) {
  const now = Date.now();
  const cached = provinceCache.get(pid);
  if (cached && now - cached.at < CACHE_TTL_MS) {
    return cached.dataset;
  }

  if (inFlight.has(pid)) {
    return inFlight.get(pid);
  }

  const promise = (async () => {
    let lastError = null;
    for (const base of UPSTREAM_BASES) {
      const url = `${base}/FiltroProvincia/${pid}`;
      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; GasolinerasPWA/1.1)',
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

        const dataset = {
          updatedAt: data.Fecha || '',
          source: new URL(url).hostname,
          stale: false,
          stations: normalizeStations(data.ListaEESSPrecio),
        };
        provinceCache.set(pid, { dataset, at: Date.now() });
        return dataset;
      } catch (err) {
        lastError = err;
      }
    }

    if (cached) {
      return { ...cached.dataset, stale: true };
    }

    throw lastError || new Error(`No se pudieron obtener los precios de la provincia ${pid}`);
  })();

  inFlight.set(pid, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(pid);
  }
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
    const latDelta = radiusKm / 111.0;
    const lonDelta = radiusKm / (111.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));

    const provinceIds = findMatchingProvinces(lat, lon, latDelta, lonDelta);
    if (provinceIds.length === 0) {
      return jsonResponse(
        {
          updatedAt: '',
          source: 'none',
          stale: false,
          provinces: [],
          fuel,
          fuelLabel: FUELS[fuel].label,
          radiusKm,
          center: { lat, lon },
          stats: { count: 0, minPrice: null, avgPrice: null, maxPrice: null },
          stations: [],
        },
        200,
        { 'Cache-Control': 'public, max-age=900, stale-while-revalidate=1800' }
      );
    }

    const datasets = await Promise.all(provinceIds.map((pid) => fetchProvinceDataset(pid)));

    const seenIds = new Set();
    const matched = [];
    let updatedAt = '';
    let source = '';
    let stale = false;

    for (const ds of datasets) {
      if (ds.updatedAt && !updatedAt) updatedAt = ds.updatedAt;
      if (ds.source && !source) source = ds.source;
      if (ds.stale) stale = true;

      for (const s of ds.stations) {
        if (s.id && seenIds.has(s.id)) continue;
        const price = s.prices[fuel];
        if (price === null || price <= 0) continue;
        if (only24h && !s.is24h) continue;
        if (Math.abs(s.lat - lat) > latDelta || Math.abs(s.lon - lon) > lonDelta) continue;

        const distanceKm = haversineKm(lat, lon, s.lat, s.lon);
        if (distanceKm > radiusKm) continue;

        if (s.id) seenIds.add(s.id);
        matched.push({
          ...s,
          distanceKm: Math.round(distanceKm * 100) / 100,
          price,
        });
      }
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
        updatedAt,
        source,
        stale,
        provinces: provinceIds,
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
      { 'Cache-Control': 'public, max-age=900, stale-while-revalidate=1800' }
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
