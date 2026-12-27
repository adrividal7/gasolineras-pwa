(() => {
  'use strict';

  const FUEL_LABELS = {
    g95: 'Gasolina 95 E5',
    diesel: 'Diésel A',
    g98: 'Gasolina 98 E5',
    diesel_plus: 'Diésel+',
    glp: 'GLP',
    adblue: 'AdBlue',
    gnc: 'GNC',
  };

  const FUEL_FIELDS = {
    g95: 'Precio Gasolina 95 E5',
    diesel: 'Precio Gasoleo A',
    g98: 'Precio Gasolina 98 E5',
    diesel_plus: 'Precio Gasoleo Premium',
    glp: 'Precio Gases licuados del petróleo',
    adblue: 'Precio Adblue',
    gnc: 'Precio Gas Natural Comprimido',
  };

  const DIRECT_UPSTREAM_BASES = [
    'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres',
    'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres',
  ];

  // Bounding boxes [minLat, maxLat, minLon, maxLon] of all 52 Spanish provinces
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
    '35': [27.723, 29.3, -15.826, -13.38],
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

  const PROVINCE_CACHE_TTL_MS = 15 * 60 * 1000;
  const directProvinceCache = new Map();

  const DEFAULT_CENTER = { lat: 40.4168, lon: -3.7038 }; // Puerta del Sol, Madrid (fallback inicial)
  const STORAGE_KEY = 'gasolineras_prefs_v1';
  const LAST_RESULT_KEY = 'gasolineras_last_result_v1';
  const LAST_RESULT_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 horas

  let activeFetchController = null;

  const state = {
    lat: null,
    lon: null,
    userLat: null,
    userLon: null,
    fuel: 'g95',
    radius: 10,
    sort: 'price',
    only24h: false,
    view: 'split',
    stations: [],
    stats: null,
    selectedId: null,
    loading: false,
    programmaticMove: false,
  };

  // DOM references
  const appEl = document.getElementById('app');
  const updatedLabel = document.getElementById('updatedLabel');
  const btnLocate = document.getElementById('btnLocate');
  const btnRefresh = document.getElementById('btnRefresh');
  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');
  const fuelBar = document.getElementById('fuelBar');
  const radiusSelect = document.getElementById('radiusSelect');
  const sortSelect = document.getElementById('sortSelect');
  const btn24h = document.getElementById('btn24h');
  const viewButtons = document.querySelectorAll('.view-btn');
  const btnSearchArea = document.getElementById('btnSearchArea');
  const statsBar = document.getElementById('statsBar');
  const statMin = document.getElementById('statMin');
  const statAvg = document.getElementById('statAvg');
  const statCount = document.getElementById('statCount');
  const statusBox = document.getElementById('statusBox');
  const stationsList = document.getElementById('stationsList');
  const iosInstallBanner = document.getElementById('iosInstallBanner');
  const btnDismissInstall = document.getElementById('btnDismissInstall');
  const sheetBackdrop = document.getElementById('sheetBackdrop');
  const detailSheet = document.getElementById('detailSheet');
  const sheetTitle = document.getElementById('sheetTitle');
  const sheetAddress = document.getElementById('sheetAddress');
  const sheetBody = document.getElementById('sheetBody');
  const btnCloseSheet = document.getElementById('btnCloseSheet');

  // Map references
  let map = null;
  let markersLayer = null;
  let userMarker = null;
  let radiusCircle = null;
  const markerById = new Map();

  // Helpers
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
    return val.toFixed(3).replace('.', ',') + ' €';
  }

  function formatEuros(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
    return val.toFixed(2).replace('.', ',') + ' €';
  }

  function formatDistance(km) {
    if (typeof km !== 'number' || !Number.isFinite(km)) return '—';
    if (km < 1) return `${Math.round(km * 1000)} m`;
    return `${km.toFixed(1).replace('.', ',')} km`;
  }

  function priceTier(price, stats) {
    if (!stats || stats.minPrice === null || stats.maxPrice === null) return 'low';
    const span = stats.maxPrice - stats.minPrice;
    if (span < 0.015) return 'low';
    const ratio = (price - stats.minPrice) / span;
    if (ratio <= 0.33) return 'low';
    if (ratio <= 0.68) return 'mid';
    return 'high';
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          fuel: state.fuel,
          radius: state.radius,
          sort: state.sort,
          only24h: state.only24h,
        })
      );
    } catch {
      // ignore storage errors in private mode
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.fuel && FUEL_LABELS[saved.fuel]) state.fuel = saved.fuel;
      if ([2, 5, 10, 25, 50].includes(Number(saved.radius))) state.radius = Number(saved.radius);
      if (['price', 'distance'].includes(saved.sort)) state.sort = saved.sort;
      if (typeof saved.only24h === 'boolean') state.only24h = saved.only24h;
    } catch {
      // ignore malformed prefs
    }
  }

  function syncControlsUI() {
    fuelBar.querySelectorAll('.fuel-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.fuel === state.fuel);
    });
    radiusSelect.value = String(state.radius);
    sortSelect.value = state.sort;
    btn24h.classList.toggle('active', state.only24h);
    btn24h.setAttribute('aria-pressed', String(state.only24h));
  }

  function setStatus(html, isError = false) {
    if (!html) {
      statusBox.classList.add('hidden');
      statusBox.classList.remove('error');
      statusBox.innerHTML = '';
      return;
    }
    statusBox.innerHTML = html;
    statusBox.classList.toggle('error', isError);
    statusBox.classList.remove('hidden');
  }

  function setView(view) {
    state.view = view;
    appEl.dataset.view = view;
    viewButtons.forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (map && view !== 'list') {
      setTimeout(() => map.invalidateSize(), 60);
    }
  }

  const IGN_TILE_URL =
    'https://www.ign.es/wmts/ign-base?layer=IGNBaseTodo&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}';
  const ESRI_TILE_URL =
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';

  // Initialize Leaflet Map (fast IGN España tiles + automatic Esri CDN fallback, no wasted Madrid tiles)
  function initMap(initialCoords = null) {
    map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    });

    let activeTileLayer = null;
    let ignErrors = 0;
    let usingFallbackTiles = false;

    function attachTileLayer(url, attribution, maxNativeZoom) {
      if (activeTileLayer) map.removeLayer(activeTileLayer);
      activeTileLayer = L.tileLayer(url, {
        maxNativeZoom,
        maxZoom: 19,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 4,
        crossOrigin: true,
        attribution,
      });

      if (!usingFallbackTiles) {
        activeTileLayer.on('tileerror', () => {
          ignErrors += 1;
          if (ignErrors >= 4 && !usingFallbackTiles) {
            usingFallbackTiles = true;
            attachTileLayer(ESRI_TILE_URL, '&copy; Esri &amp; contributors', 18);
          }
        });
        activeTileLayer.on('tileload', () => {
          ignErrors = 0;
        });
      }

      activeTileLayer.addTo(map);
    }

    attachTileLayer(
      IGN_TILE_URL,
      '&copy; <a href="https://www.ign.es">IGN España</a>',
      18
    );

    if (initialCoords) {
      state.programmaticMove = true;
      map.setView([initialCoords.lat, initialCoords.lon], zoomForRadius(state.radius), { animate: false });
    }

    L.control.zoom({ position: 'bottomright' }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);

    map.on('moveend', () => {
      if (state.programmaticMove) {
        state.programmaticMove = false;
        return;
      }
      if (state.lat !== null && state.lon !== null) {
        const c = map.getCenter();
        const moved = Math.hypot(c.lat - state.lat, c.lng - state.lon);
        if (moved > 0.008) {
          btnSearchArea.classList.remove('hidden');
        }
      }
    });
  }

  function ensureMapView(lat, lon) {
    if (map && !map._loaded) {
      state.programmaticMove = true;
      map.setView([lat, lon], zoomForRadius(state.radius), { animate: false });
    }
  }

  function updateUserDot(lat, lon) {
    if (!map) return;
    ensureMapView(lat, lon);
    if (userMarker) {
      userMarker.setLatLng([lat, lon]);
    } else {
      const icon = L.divIcon({
        className: 'price-marker-wrapper',
        html: '<div class="user-dot"></div>',
        iconSize: [16, 16],
      });
      userMarker = L.marker([lat, lon], { icon, interactive: false, zIndexOffset: 2000 }).addTo(map);
    }
  }

  function updateRadiusCircle(lat, lon, radiusKm) {
    if (!map) return;
    ensureMapView(lat, lon);
    if (radiusCircle) {
      radiusCircle.setLatLng([lat, lon]);
      radiusCircle.setRadius(radiusKm * 1000);
    } else {
      radiusCircle = L.circle([lat, lon], {
        radius: radiusKm * 1000,
        color: '#10b981',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#10b981',
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(map);
    }
  }

  function zoomForRadius(radiusKm) {
    if (radiusKm <= 2) return 14;
    if (radiusKm <= 5) return 13;
    if (radiusKm <= 10) return 12;
    if (radiusKm <= 25) return 11;
    return 10;
  }

  function formatUpdatedLabel(updatedAt) {
    if (!updatedAt) return 'Precios oficiales MITECO';
    const m = String(updatedAt).match(/^(\d{1,2})\/(\d{1,2})\/\d{4}\s+(\d{1,2}):(\d{2})/);
    if (!m) return `Act. ${updatedAt}`;
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    const hh = m[3].padStart(2, '0');
    return `Act. ${dd}/${mm} · ${hh}:${m[4]}`;
  }

  function saveLastResult(lat, lon, data) {
    try {
      localStorage.setItem(
        LAST_RESULT_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          lat,
          lon,
          fuel: state.fuel,
          radius: state.radius,
          sort: state.sort,
          only24h: state.only24h,
          updatedAt: data.updatedAt || '',
          stats: data.stats || null,
          stations: data.stations || [],
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  function restoreLastResult() {
    try {
      const raw = localStorage.getItem(LAST_RESULT_KEY);
      if (!raw) return false;
      const cached = JSON.parse(raw);
      if (!cached || Date.now() - cached.savedAt > LAST_RESULT_MAX_AGE_MS) return false;
      if (cached.fuel !== state.fuel || cached.radius !== state.radius || cached.only24h !== state.only24h) {
        return false;
      }
      if (!Array.isArray(cached.stations) || cached.stations.length === 0) return false;

      state.lat = cached.lat;
      state.lon = cached.lon;
      state.stations = cached.stations;
      state.stats = cached.stats;

      if (cached.updatedAt) {
        updatedLabel.textContent = formatUpdatedLabel(cached.updatedAt);
        updatedLabel.title = `Actualizado: ${cached.updatedAt}`;
      }

      updateRadiusCircle(cached.lat, cached.lon, state.radius);
      if (map) {
        state.programmaticMove = true;
        map.setView([cached.lat, cached.lon], zoomForRadius(state.radius), { animate: false });
      }
      renderStats();
      renderMarkers();
      renderList();
      return true;
    } catch {
      return false;
    }
  }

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

  function normalizeMinistryStations(rawList) {
    const result = [];
    for (const s of rawList) {
      if (s['Tipo Venta'] && s['Tipo Venta'] !== 'P') continue;
      const lat = parseSpanishFloat(s['Latitud']);
      const lon = parseSpanishFloat(s['Longitud (WGS84)']);
      if (lat === null || lon === null) continue;

      const prices = {};
      for (const [key, field] of Object.entries(FUEL_FIELDS)) {
        prices[key] = parseSpanishFloat(s[field]);
      }

      const schedule = (s['Horario'] || '').trim();
      result.push({
        id: s['IDEESS'] || '',
        name: (s['Rótulo'] || 'Gasolinera').trim(),
        address: (s['Dirección'] || '').trim(),
        locality: (s['Localidad'] || '').trim(),
        municipality: (s['Municipio'] || '').trim(),
        province: (s['Provincia'] || '').trim(),
        cp: (s['C.P.'] || '').trim(),
        schedule,
        is24h: /24\s*H/i.test(schedule),
        margin: (s['Margen'] || '').trim(),
        lat,
        lon,
        prices,
      });
    }
    return result;
  }

  async function fetchProvinceDirect(pid, { signal, forceRefresh = false } = {}) {
    const cached = directProvinceCache.get(pid);
    if (!forceRefresh && cached && Date.now() - cached.at < PROVINCE_CACHE_TTL_MS) {
      return cached.dataset;
    }

    let lastErr = null;
    for (const base of DIRECT_UPSTREAM_BASES) {
      const url = `${base}/FiltroProvincia/${pid}`;
      try {
        // Simple CORS GET (no custom headers -> zero OPTIONS preflight)
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = await res.json();
        if (!Array.isArray(raw?.ListaEESSPrecio)) {
          throw new Error('Formato inesperado');
        }
        const dataset = {
          updatedAt: raw.Fecha || '',
          stations: normalizeMinistryStations(raw.ListaEESSPrecio),
        };
        directProvinceCache.set(pid, { dataset, at: Date.now() });
        return dataset;
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        lastErr = err;
      }
    }

    if (cached) return cached.dataset;
    throw lastErr || new Error('Sin conexión directa con el Ministerio');
  }

  async function queryDirectFromMinistry(lat, lon, { signal, forceRefresh = false } = {}) {
    const radiusKm = state.radius;
    const latDelta = radiusKm / 111.0;
    const lonDelta = radiusKm / (111.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
    const provinceIds = findMatchingProvinces(lat, lon, latDelta, lonDelta);

    if (provinceIds.length === 0) {
      return {
        updatedAt: '',
        stats: { count: 0, minPrice: null, avgPrice: null, maxPrice: null },
        stations: [],
      };
    }

    const datasets = await Promise.all(
      provinceIds.map((pid) => fetchProvinceDirect(pid, { signal, forceRefresh }))
    );

    const seenIds = new Set();
    const matched = [];
    let updatedAt = '';

    for (const ds of datasets) {
      if (ds.updatedAt && !updatedAt) updatedAt = ds.updatedAt;
      for (const s of ds.stations) {
        if (s.id && seenIds.has(s.id)) continue;
        const price = s.prices[state.fuel];
        if (price === null || price <= 0) continue;
        if (state.only24h && !s.is24h) continue;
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

    if (state.sort === 'distance') {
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

    return {
      updatedAt,
      stats: { count: totalCount, minPrice, avgPrice, maxPrice },
      stations: matched.slice(0, 60),
    };
  }

  async function queryViaProxy(lat, lon, { signal } = {}) {
    const params = new URLSearchParams({
      lat: lat.toFixed(3),
      lon: lon.toFixed(3),
      fuel: state.fuel,
      radius: String(state.radius),
      sort: state.sort,
      only24h: state.only24h ? '1' : '0',
      limit: '60',
    });
    const res = await fetch(`/api/gasolineras?${params.toString()}`, { signal });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // Hybrid 3-layer fetch:
  // 1) Direct from user's Spanish IP to MITECO FiltroProvincia (avoids cloud IP blocks + 0ms filter switches)
  // 2) Automatic fallback to /api/gasolineras (Vercel Paris cdg1 / Cloudflare)
  // 3) Preserves local cached results if Ministry is temporarily unreachable
  async function fetchStations(lat, lon, { fitMap = true, preserveList = false, forceRefresh = false } = {}) {
    if (activeFetchController) {
      activeFetchController.abort();
    }
    const controller = new AbortController();
    activeFetchController = controller;

    state.lat = lat;
    state.lon = lon;
    state.loading = true;
    btnSearchArea.classList.add('hidden');
    btnRefresh.classList.add('spinning');

    const keepVisible = preserveList && state.stations.length > 0;
    if (keepVisible) {
      updatedLabel.textContent = 'Actualizando...';
    } else {
      setStatus('<strong>Buscando precios actualizados...</strong>Consultando tu provincia.');
      stationsList.innerHTML = '';
    }

    if (map && (fitMap || !map._loaded)) {
      state.programmaticMove = true;
      map.setView([lat, lon], zoomForRadius(state.radius), { animate: Boolean(map._loaded) });
    }
    updateRadiusCircle(lat, lon, state.radius);

    try {
      let data;
      try {
        data = await queryDirectFromMinistry(lat, lon, {
          signal: controller.signal,
          forceRefresh,
        });
      } catch (directErr) {
        if (directErr?.name === 'AbortError') throw directErr;
        // Fallback to serverless proxy if direct fetch is blocked by network/CORS
        data = await queryViaProxy(lat, lon, { signal: controller.signal });
      }
      if (controller.signal.aborted) return;

      state.stations = data.stations || [];
      state.stats = data.stats || null;
      state.selectedId = null;

      if (data.updatedAt) {
        updatedLabel.textContent = formatUpdatedLabel(data.updatedAt);
        updatedLabel.title = `Actualizado: ${data.updatedAt}`;
      }

      saveLastResult(lat, lon, data);
      renderStats();
      renderMarkers();
      renderList();

      if (state.stations.length === 0) {
        setStatus(
          `<strong>No hay gasolineras con ${escapeHtml(FUEL_LABELS[state.fuel])} en ${state.radius} km</strong>Prueba a ampliar el radio o desactivar el filtro 24h.`
        );
      } else {
        setStatus('');
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (keepVisible) {
        updatedLabel.textContent = 'Mostrando caché local';
        setStatus(
          `<strong>Ministerio temporalmente lento</strong>Mostrando los últimos precios guardados. Pulsa actualizar para reintentar.`
        );
      } else {
        statsBar.classList.add('hidden');
        setStatus(
          `<strong>No se pudieron cargar los precios</strong>${escapeHtml(err.message)}. Pulsa el botón de actualizar para reintentar.`,
          true
        );
      }
    } finally {
      if (activeFetchController === controller) {
        activeFetchController = null;
        state.loading = false;
        btnRefresh.classList.remove('spinning');
      }
    }
  }

  function renderStats() {
    if (!state.stats || !state.stats.count) {
      statsBar.classList.add('hidden');
      return;
    }
    statMin.textContent = formatPrice(state.stats.minPrice);
    statAvg.textContent = formatPrice(state.stats.avgPrice);
    statCount.textContent = String(state.stats.count);
    statsBar.classList.remove('hidden');
  }

  function renderMarkers() {
    markersLayer.clearLayers();
    markerById.clear();

    const total = state.stations.length;
    // Render expensive ones first so cheapest pins sit visually on top
    const orderedForMap = [...state.stations].sort((a, b) => b.price - a.price);

    orderedForMap.forEach((station, idx) => {
      const tier = priceTier(station.price, state.stats);
      const label = station.price.toFixed(3).replace('.', ',');
      const icon = L.divIcon({
        className: 'price-marker-wrapper',
        html: `<div class="price-pin tier-${tier}" data-id="${escapeHtml(station.id)}">${label} €</div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([station.lat, station.lon], {
        icon,
        zIndexOffset: idx * 10 + (total - idx),
      });

      marker.on('click', () => {
        selectStation(station.id, { openSheet: true, scrollList: true, panMap: false });
      });

      marker.addTo(markersLayer);
      markerById.set(station.id, marker);
    });
  }

  function renderList() {
    const avg = state.stats?.avgPrice;
    const html = state.stations
      .map((s, idx) => {
        const tier = priceTier(s.price, state.stats);
        const isBest = idx === 0 && state.sort === 'price';
        const savings50 =
          typeof avg === 'number' && avg - s.price >= 0.01 ? (avg - s.price) * 50 : null;

        const appleMapsUrl = `https://maps.apple.com/?daddr=${s.lat},${s.lon}&dirflg=d`;
        const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;

        const metaText = savings50
          ? `<span class="savings-text">Ahorras ~${formatEuros(savings50)} en 50 L</span>`
          : escapeHtml(s.schedule || s.municipality);

        return `
          <article class="station-card" data-id="${escapeHtml(s.id)}">
            <div class="station-top">
              <div class="station-info">
                <div class="station-badges">
                  ${isBest ? '<span class="badge badge-best">#1 Más barata</span>' : `<span class="badge badge-rank">#${idx + 1}</span>`}
                  ${s.is24h ? '<span class="badge badge-24h">24H</span>' : ''}
                </div>
                <h3 class="station-name">${escapeHtml(s.name)}</h3>
                <p class="station-addr">${escapeHtml(s.address)}${s.municipality ? ` · ${escapeHtml(s.municipality)}` : ''}</p>
              </div>
              <div class="station-price-box">
                <div class="station-price price-${tier}">${formatPrice(s.price)}</div>
                <div class="station-unit">por litro</div>
                <div class="station-dist">${formatDistance(s.distanceKm)}</div>
              </div>
            </div>
            <div class="station-footer">
              <div class="station-meta">${metaText}</div>
              <div class="station-actions">
                <a class="nav-link primary" href="${appleMapsUrl}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Apple Maps</a>
                <a class="nav-link" href="${googleMapsUrl}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Google</a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    stationsList.innerHTML = html;

    stationsList.querySelectorAll('.station-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectStation(card.dataset.id, { openSheet: true, scrollList: false, panMap: true });
      });
    });
  }

  function selectStation(id, { openSheet = true, scrollList = false, panMap = true } = {}) {
    state.selectedId = id;
    const station = state.stations.find((s) => s.id === id);
    if (!station) return;

    // Highlight list card
    stationsList.querySelectorAll('.station-card').forEach((card) => {
      const active = card.dataset.id === id;
      card.classList.toggle('selected', active);
      if (active && scrollList) {
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    // Highlight map pin
    document.querySelectorAll('.price-pin').forEach((pin) => {
      pin.classList.toggle('selected', pin.dataset.id === id);
    });

    if (panMap && map && state.view !== 'list') {
      state.programmaticMove = true;
      map.panTo([station.lat, station.lon], { animate: true });
    }

    if (openSheet) {
      openDetailSheet(station);
    }
  }

  function openDetailSheet(station) {
    sheetTitle.textContent = station.name;
    sheetAddress.textContent = `${station.address}${station.municipality ? ` · ${station.municipality}` : ''}${station.cp ? ` (${station.cp})` : ''}`;

    const priceTiles = Object.entries(FUEL_LABELS)
      .filter(([key]) => typeof station.prices?.[key] === 'number')
      .map(([key, label]) => {
        const isCurrent = key === state.fuel;
        return `
          <div class="sheet-price-tile ${isCurrent ? 'active' : ''}">
            <span>${escapeHtml(label)}</span>
            <strong>${formatPrice(station.prices[key])}</strong>
          </div>
        `;
      })
      .join('');

    const marginLabel =
      station.margin === 'D' ? 'Margen derecho' : station.margin === 'I' ? 'Margen izquierdo' : '';

    const appleMapsUrl = `https://maps.apple.com/?daddr=${station.lat},${station.lon}&dirflg=d`;
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;
    const wazeUrl = `https://waze.com/ul?ll=${station.lat},${station.lon}&navigate=yes`;

    sheetBody.innerHTML = `
      <div class="sheet-prices-grid">${priceTiles}</div>
      <div class="sheet-meta-list">
        <div><strong>Distancia:</strong> ${formatDistance(station.distanceKm)}</div>
        ${station.schedule ? `<div><strong>Horario:</strong> ${escapeHtml(station.schedule)}</div>` : ''}
        ${marginLabel ? `<div><strong>Sentido:</strong> ${marginLabel}</div>` : ''}
      </div>
      <div class="sheet-nav-row">
        <a class="sheet-nav-btn apple" href="${appleMapsUrl}" target="_blank" rel="noopener">Apple Maps</a>
        <a class="sheet-nav-btn" href="${googleMapsUrl}" target="_blank" rel="noopener">Google Maps</a>
        <a class="sheet-nav-btn" href="${wazeUrl}" target="_blank" rel="noopener">Waze</a>
      </div>
    `;

    sheetBackdrop.classList.remove('hidden');
    detailSheet.classList.remove('hidden');
  }

  function closeDetailSheet() {
    sheetBackdrop.classList.add('hidden');
    detailSheet.classList.add('hidden');
  }

  // Geolocation (fast Wi-Fi/cell triangulation first — ~150ms on iPhone)
  function locateUser({ silentFallback = false, preserveList = false } = {}) {
    if (!navigator.geolocation) {
      setStatus(
        '<strong>Geolocalización no disponible</strong>Tu navegador no soporta GPS. Puedes buscar cualquier ciudad o código postal arriba.',
        true
      );
      if (silentFallback) fetchStations(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon, { preserveList });
      return;
    }

    btnLocate.disabled = true;
    const origText = btnLocate.querySelector('span').textContent;
    btnLocate.querySelector('span').textContent = 'Localizando...';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btnLocate.disabled = false;
        btnLocate.querySelector('span').textContent = origText;
        const { latitude, longitude } = pos.coords;
        state.userLat = latitude;
        state.userLon = longitude;
        updateUserDot(latitude, longitude);
        fetchStations(latitude, longitude, { fitMap: true, preserveList });
      },
      (err) => {
        btnLocate.disabled = false;
        btnLocate.querySelector('span').textContent = origText;

        let msg = 'No se pudo obtener tu ubicación.';
        if (err.code === 1) {
          msg =
            'Permiso de ubicación denegado. En iPhone revisa Ajustes → Privacidad → Localización → Sitios web de Safari.';
        } else if (!window.isSecureContext) {
          msg =
            'En iPhone el GPS requiere HTTPS. Despliega la app gratis en Vercel o Cloudflare Pages, o busca tu ciudad arriba.';
        }

        if (silentFallback && state.lat === null) {
          fetchStations(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon, { fitMap: true }).then(() => {
            setStatus(`<strong>Mostrando Madrid por defecto</strong>${msg}`);
          });
        } else if (!preserveList) {
          setStatus(`<strong>Sin acceso al GPS</strong>${msg}`, true);
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: silentFallback ? 300000 : 15000,
      }
    );
  }

  // City / Postal Code Search (OpenStreetMap Nominatim - Spain)
  async function searchPlace(query) {
    const q = query.trim();
    if (!q) return;

    setStatus(`<strong>Buscando «${escapeHtml(q)}»...</strong>`);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=es&limit=1&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const results = await res.json();
      if (!Array.isArray(results) || results.length === 0) {
        setStatus(
          `<strong>No se encontró «${escapeHtml(q)}»</strong>Prueba con otra ciudad, calle o código postal en España.`,
          true
        );
        return;
      }
      const lat = Number.parseFloat(results[0].lat);
      const lon = Number.parseFloat(results[0].lon);
      searchInput.blur();
      fetchStations(lat, lon, { fitMap: true });
    } catch {
      setStatus('<strong>Error al buscar la dirección</strong>Revisa tu conexión e inténtalo de nuevo.', true);
    }
  }

  // Show iOS Add-to-Home-Screen hint only on iOS Safari outside standalone mode
  function checkIosInstallBanner() {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    const dismissed = localStorage.getItem('ios_install_dismissed') === '1';

    if (isIos && !isStandalone && !dismissed) {
      iosInstallBanner.classList.remove('hidden');
    }
  }

  // Event Listeners
  function bindEvents() {
    btnLocate.addEventListener('click', () => locateUser({ silentFallback: false }));

    btnRefresh.addEventListener('click', () => {
      if (state.lat !== null && state.lon !== null) {
        fetchStations(state.lat, state.lon, { fitMap: false, preserveList: true, forceRefresh: true });
      } else {
        locateUser({ silentFallback: true });
      }
    });

    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      searchPlace(searchInput.value);
    });

    fuelBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.fuel-pill');
      if (!btn || btn.dataset.fuel === state.fuel) return;
      state.fuel = btn.dataset.fuel;
      syncControlsUI();
      savePrefs();
      if (state.lat !== null && state.lon !== null) {
        fetchStations(state.lat, state.lon, { fitMap: false, preserveList: true });
      }
    });

    radiusSelect.addEventListener('change', () => {
      state.radius = Number(radiusSelect.value);
      savePrefs();
      if (state.lat !== null && state.lon !== null) {
        fetchStations(state.lat, state.lon, { fitMap: true, preserveList: true });
      }
    });

    sortSelect.addEventListener('change', () => {
      state.sort = sortSelect.value;
      savePrefs();
      if (state.stations.length > 0) {
        // Instant local re-sort (0ms), then sync with server in background
        state.stations.sort((a, b) =>
          state.sort === 'distance'
            ? a.distanceKm - b.distanceKm || a.price - b.price
            : a.price - b.price || a.distanceKm - b.distanceKm
        );
        renderList();
      }
      if (state.lat !== null && state.lon !== null) {
        fetchStations(state.lat, state.lon, { fitMap: false, preserveList: true });
      }
    });

    btn24h.addEventListener('click', () => {
      state.only24h = !state.only24h;
      syncControlsUI();
      savePrefs();
      if (state.lat !== null && state.lon !== null) {
        fetchStations(state.lat, state.lon, { fitMap: false, preserveList: true });
      }
    });

    viewButtons.forEach((btn) => {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    });

    btnSearchArea.addEventListener('click', () => {
      const c = map.getCenter();
      fetchStations(c.lat, c.lng, { fitMap: false });
    });

    btnDismissInstall.addEventListener('click', () => {
      iosInstallBanner.classList.add('hidden');
      try {
        localStorage.setItem('ios_install_dismissed', '1');
      } catch {
        // ignore
      }
    });

    btnCloseSheet.addEventListener('click', closeDetailSheet);
    sheetBackdrop.addEventListener('click', closeDetailSheet);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDetailSheet();
    });
  }

  // Register Service Worker for PWA installability & auto-refresh on update
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.isSecureContext) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloading) {
          reloading = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker.register('/sw.js').then((reg) => {
        reg.update().catch(() => {});
      }).catch(() => {});
    }
  }

  // Read ?lat=...&lon=... from URL (supports iOS Shortcuts with dot or Spanish comma decimals)
  function getUrlCoords() {
    try {
      const qs = new URLSearchParams(window.location.search);
      const rawLat = qs.get('lat');
      const rawLon = qs.get('lon') || qs.get('lng');
      if (!rawLat || !rawLon) return null;
      const lat = Number.parseFloat(rawLat.replace(',', '.'));
      const lon = Number.parseFloat(rawLon.replace(',', '.'));
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return { lat, lon };
      }
    } catch {
      // ignore invalid URL params
    }
    return null;
  }

  function getSavedCoords() {
    try {
      const raw = localStorage.getItem(LAST_RESULT_KEY);
      if (!raw) return null;
      const cached = JSON.parse(raw);
      if (typeof cached?.lat === 'number' && typeof cached?.lon === 'number') {
        return { lat: cached.lat, lon: cached.lon };
      }
    } catch {
      // ignore
    }
    return null;
  }

  // Bootstrap:
  // 1) If launched with ?lat=&lon= (e.g. iOS Shortcut): jump straight there with 0 GPS popups
  // 2) Else if we have a saved zone: show cached result in 0ms & refresh prices silently (0 GPS popups!)
  // 3) First visit ever: request GPS once
  loadPrefs();
  syncControlsUI();
  const urlCoords = getUrlCoords();
  const savedCoords = getSavedCoords();
  initMap(urlCoords || savedCoords);
  bindEvents();
  checkIosInstallBanner();
  registerServiceWorker();

  if (urlCoords) {
    state.userLat = urlCoords.lat;
    state.userLon = urlCoords.lon;
    updateUserDot(urlCoords.lat, urlCoords.lon);
    fetchStations(urlCoords.lat, urlCoords.lon, { fitMap: true, preserveList: false });
  } else if (savedCoords) {
    const hadCache = restoreLastResult();
    fetchStations(savedCoords.lat, savedCoords.lon, { fitMap: !hadCache, preserveList: hadCache });
  } else {
    locateUser({ silentFallback: true, preserveList: false });
  }
})();
