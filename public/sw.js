/*
 * Service Worker del prototipo LCE Obras.
 * Estrategias:
 *  - App shell (/, manifest, iconos): precache y network-first con respaldo en caché.
 *  - /data/*.json (semillas): network-first con respaldo en caché.
 *  - JS/CSS e imágenes: network-first con respaldo (permite actualizar en desarrollo).
 *  - Navegación offline: devuelve la última respuesta de "/" cacheada.
 */
const CACHE = "lce-obras-v10";
const PRECACHE = [
  "/",
  "/manifest.webmanifest",
  "/assets/favicon-lce-192.png",
  "/assets/icon-512.png",
  "/assets/logo-lce.png",
  "/assets/logo-lce-blanco.png",
  "/assets/lce-hero.webp",
  "/fonts/inter-latin-400-normal.woff2",
  "/fonts/inter-latin-500-normal.woff2",
  "/fonts/inter-latin-600-normal.woff2",
  "/fonts/inter-latin-700-normal.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("lce-obras-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // Semillas JSON: network-first (siempre frescas con conexión; caché solo de respaldo offline)
  if (url.pathname.startsWith("/data/")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || Response.error()))
    );
    return;
  }

  // Navegación: red primero, caché de respaldo (permite seguir usando la app sin conexión)
  if (req.mode === "navigate" && url.pathname === "/") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || Response.error()))
    );
    return;
  }

  // Resto de recursos: network-first con respaldo
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
