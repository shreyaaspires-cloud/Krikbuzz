/* Krikbuzz Live service worker: versioned app-shell precache, offline last scorecard and
   Wicket Web Push display. Never caches chat, tokens, profile, predictions or writes. */
const PRECACHE = "__KB_PRECACHE__";
const VERSION = "__KB_VERSION__";
const SHELL_CACHE = `krikbuzz-shell-${VERSION}`;
const DATA_CACHE = 'krikbuzz-scorecard-data-v1';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icons/icon.svg', '/art/stadium-night.svg'];
const PRECACHE_LIST = Array.isArray(PRECACHE) && PRECACHE.length > 0 ? PRECACHE : SHELL;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE_LIST.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isCacheableScorecard(url) {
  return /^\/api\/matches\/[^/]+\/scorecard$/.test(url.pathname);
}

function isPrivatePath(pathname) {
  return (
    pathname.startsWith('/api/auth') ||
    pathname === '/api/me' ||
    pathname === '/api/push/subscribe' ||
    pathname === '/api/push/unsubscribe' ||
    pathname.startsWith('/api/admin') ||
    pathname.includes('/chat') ||
    pathname.includes('/predictions') ||
    pathname.includes('/ask') ||
    pathname.includes('/leaderboard') ||
    pathname.includes('/ws')
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivatePath(url.pathname)) return;

  // Last public scorecard: network first, fall back to cached copy when offline.
  if (isCacheableScorecard(url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set('X-KB-Cached-At', new Date().toISOString());
            return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers });
          }
          return new Response(JSON.stringify({ detail: { code: 'offline', message: 'Offline and no saved scorecard yet.' } }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }),
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    // Other public reads: network only (no stale API data beyond the scorecard).
    return;
  }

  // Navigations: network first, fall back to cached app shell for offline deep links.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')) || Response.error()),
    );
    return;
  }

  // Static assets (hashed JS/CSS/fonts/art): cache first, then network.
  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/art/') || url.pathname.startsWith('/icons/'))) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        }),
    ),
  );
});

// Wicket Web Push: shown only when the server sends a real Web Push message.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Krikbuzz Live';
  const options = {
    body: typeof data.body === 'string' ? data.body : 'A wicket has fallen in the live match.',
    tag: typeof data.tag === 'string' ? data.tag : 'krikbuzz-wicket',
    icon: '/icons/icon.svg',
    badge: '/icons/icon.svg',
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/match/demo' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/match/demo';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(target).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
