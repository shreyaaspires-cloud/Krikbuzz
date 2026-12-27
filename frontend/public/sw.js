/* Krikbuzz Live service worker: versioned app-shell precache, offline public snapshots/scorecards
   with authentic saved-at timestamps, and Web Push display. Never caches tokens, profile, chat,
   predictions, ask, leaderboard, or admin routes. */
const PRECACHE = "__KB_PRECACHE__";
const VERSION = "__KB_VERSION__";
const SHELL_CACHE = `krikbuzz-shell-${VERSION}`;
const DATA_CACHE = 'krikbuzz-public-data-v2';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon.svg',
  '/art/hero-batter.jpg',
  '/art/recap-celebration.jpg',
  '/art/recap-gold.jpg',
];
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
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('krikbuzz-') && k !== SHELL_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheablePublicData(pathname) {
  return (
    pathname === '/api/matches' ||
    /^\/api\/matches\/[^/]+$/.test(pathname) ||
    /^\/api\/matches\/[^/]+\/scorecard$/.test(pathname) ||
    /^\/api\/matches\/[^/]+\/highlights(\/\d+)?$/.test(pathname)
  );
}

function isPrivatePath(pathname) {
  return (
    pathname.startsWith('/api/auth') ||
    pathname === '/api/me' ||
    pathname.startsWith('/api/push/') ||
    pathname.startsWith('/api/admin') ||
    pathname.includes('/chat') ||
    pathname.includes('/predictions') ||
    pathname.includes('/ask') ||
    pathname.includes('/leaderboard') ||
    pathname.includes('/ws')
  );
}

async function storeWithTimestamp(cache, req, res) {
  const clone = res.clone();
  const body = await clone.arrayBuffer();
  const headers = new Headers(clone.headers);
  headers.set('X-KB-Saved-At', new Date().toISOString());
  const stamped = new Response(body, {
    status: clone.status,
    statusText: clone.statusText,
    headers,
  });
  await cache.put(req, stamped);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivatePath(url.pathname)) return;

  if (isCacheablePublicData(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.ok) {
            const cache = await caches.open(DATA_CACHE);
            await storeWithTimestamp(cache, req, res).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) {
            const headers = new Headers(cached.headers);
            const savedAt = cached.headers.get('X-KB-Saved-At') || '';
            if (savedAt) headers.set('X-KB-Cached-At', savedAt);
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers,
            });
          }
          return new Response(
            JSON.stringify({ detail: { code: 'offline', message: 'Offline and no saved data yet.' } }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }),
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.ok) {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put('/index.html', res.clone()).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')) || Response.error()),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then(async (res) => {
          if (
            res.ok &&
            (url.pathname.startsWith('/assets/') ||
              url.pathname.startsWith('/art/') ||
              url.pathname.startsWith('/icons/'))
          ) {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(req, res.clone()).catch(() => undefined);
          }
          return res;
        }),
    ),
  );
});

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
