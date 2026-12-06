# Gasolineras España (PWA para iPhone)

Web App instalable (PWA) ligera y gratuita para consultar los **precios oficiales actualizados** de las gasolineras cercanas a tu ubicación en España, con mapa interactivo, filtros por combustible y navegación directa a **Apple Maps**, **Google Maps** y **Waze**.

## Qué incluye

- **Datos oficiales del Ministerio (MITECO)** con fallback automático entre los dos servidores oficiales y caché de 15 minutos en el proxy API (tu iPhone descarga solo ~10 KB en vez de los ~15 MB completos).
- **Mapa interactivo gratuito** (Leaflet + OpenStreetMap/CARTO) con pines de precio codificados por color (verde = más baratas, ámbar = intermedias, rojo = más caras).
- **Filtros guardados automáticamente:** Gasolina 95 E5, Diésel A, 98 E5, Diésel+, GLP, AdBlue, radio (2 / 5 / 10 / 25 km), orden por precio o distancia y filtro **24h**.
- **Búsqueda flexible:** por GPS (`Mi ubicación`), escribiendo cualquier ciudad/CP o moviendo el mapa (`Buscar en esta zona`).
- **Diseño nativo para iPhone:** soporte de `safe-area` (Dynamic Island / notch), modo pantalla completa (`standalone`), icono PNG para pantalla de inicio y botón directo a **Apple Maps**.

---

## Estructura del proyecto

```text
gasolineras-pwa/
├── public/                 # Frontend estático (PWA)
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icons/
├── api/
│   └── gasolineras.js      # Serverless Function lista para Vercel
├── functions/api/
│   └── gasolineras.js      # Pages Function lista para Cloudflare Pages
├── vercel.json
└── dev_server.py           # Servidor local de pruebas (solo Python 3)
```

---

## 1. Probar en local (en tu PC)

No necesitas instalar ninguna librería ni Node.js; solo Python 3:

```powershell
cd gasolineras-pwa
python dev_server.py
```

Abre en tu navegador: **http://localhost:8080**

> **Nota sobre iPhone y GPS:** iOS Safari **exige HTTPS** para conceder acceso al GPS y para instalar la PWA. Para usarla de verdad en tu iPhone, despliégala gratis en 2 minutos con cualquiera de las dos opciones siguientes.

---

## 2. Desplegar gratis con HTTPS (para usar en tu iPhone)

### Opción A — Vercel (recomendada, la más sencilla)

1. Crea una cuenta gratuita en [vercel.com](https://vercel.com) (puedes entrar con GitHub).
2. Sube la carpeta `gasolineras-pwa` a un repositorio de GitHub (puede ser privado).
3. En Vercel, pulsa **Add New → Project**, selecciona tu repositorio y pulsa **Deploy** (detectará automáticamente `vercel.json`, `public/` y `/api/gasolineras`).
4. En ~30 segundos tendrás tu URL HTTPS (ej. `https://tu-gasolineras.vercel.app`).

### Opción B — Cloudflare Pages

1. Crea una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com).
2. Ve a **Workers & Pages → Create → Pages → Connect to Git** y elige tu repositorio.
3. En configuración del build:
   - **Framework preset:** `None`
   - **Build command:** *(déjalo vacío)*
   - **Build output directory:** `public`
4. Pulsa **Save and Deploy**. Cloudflare detectará automáticamente `functions/api/gasolineras.js` y publicará tu app con HTTPS gratuito.

---

## 3. Instalarla en tu iPhone como una app

1. Abre tu URL HTTPS en **Safari** (importante: usa Safari, no Chrome).
2. Pulsa el botón **Compartir** (cuadrado con flecha hacia arriba).
3. Elige **«Añadir a pantalla de inicio»** y pulsa **Añadir**.
4. Ábrela desde el nuevo icono en tu pantalla de inicio y acepta el permiso de ubicación.

*Consejo:* Si quieres que el iPhone no te vuelva a preguntar por el permiso de GPS cada vez, ve a **Ajustes → Privacidad y seguridad → Localización → Sitios web de Safari → Al usar la app**.
