const CACHE = "smartcal-shell-v12";
const VISUALS_CACHE = "smartcal-visuals-v1";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest?v=2",
  "/smartcal-logo.svg",
  "/icons/smartcal-192.png",
  "/icons/smartcal-512.png",
  "/icons/smartcal-512-maskable.png",
  "/visuals/welcome-hero.webp",
  "/visuals/ai-scanning.webp",
  "/visuals/empty-plate.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE && key !== VISUALS_CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.origin !== self.location.origin) return;

  // Cache-first for static illustrations & exercise diagrams in /visuals/
  if (url.pathname.startsWith("/visuals/")) {
    event.respondWith(
      caches.open(VISUALS_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const response = await fetch(event.request);
        if (response.ok) cache.put(event.request, response.clone()).catch(() => {});
        return response;
      }),
    );
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      new Promise((resolve) => {
        let settled = false;
        const finish = (resp) => {
          if (!settled) {
            settled = true;
            resolve(resp);
          }
        };
        const timer = setTimeout(() => {
          caches
            .match(event.request)
            .then((cached) => cached || caches.match("/"))
            .then((fallback) => {
              if (fallback) finish(fallback);
            });
        }, 6000);
        fetch(event.request)
          .then((response) => {
            clearTimeout(timer);
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
            }
            finish(response);
          })
          .catch(() => {
            clearTimeout(timer);
            caches
              .match(event.request)
              .then((cached) => cached || caches.match("/"))
              .then((fallback) => finish(fallback || Response.error()));
          });
      }),
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match("/"))),
  );
});

self.addEventListener("push", (event) => {
  let payload = { title: "SmartCal", body: "Загляни в дневник, когда будет удобно.", url: "/" };
  try {
    if (event.data) {
      const data = event.data.json();
      payload = {
        title: data.title || payload.title,
        body: data.body || payload.body,
        url: data.url || "/",
      };
    }
  } catch {
    if (event.data) payload.body = event.data.text() || payload.body;
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/smartcal-192.png",
      badge: "/icons/smartcal-192.png",
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
