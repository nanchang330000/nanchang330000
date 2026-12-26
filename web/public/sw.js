// 网上南昌 PWA service worker.
// Copied verbatim from public/ to <base>sw.js, so the base path is derived from
// the registration scope instead of being hardcoded to '/'.

const VERSION = 'v3';
const CACHE_PREFIX = 'nanchang-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${VERSION}`;

const SCOPE_PATH = new URL(self.registration.scope).pathname;
const BASE = SCOPE_PATH.endsWith('/') ? SCOPE_PATH : `${SCOPE_PATH}/`;

const SHELL_FILES = [
  '',
  'index.html',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];
const INDEX_URL = `${BASE}index.html`;

// API, WebSocket endpoints and the admin panel must always hit the network.
const NEVER_CACHE = /(^|\/)(api|ws|admin)(\/|$)/;
const ASSET_DESTINATIONS = new Set(['script', 'style', 'font', 'image', 'audio', 'video', 'track', 'worker', 'manifest']);
const ASSET_PREFIXES = /^(assets|icons|voices|draco|world|models)\//;

function relativePath(pathname) {
  return pathname.startsWith(BASE) ? pathname.slice(BASE.length) : null;
}

function isCacheablePath(pathname) {
  const relative = relativePath(pathname);
  return relative !== null && !NEVER_CACHE.test(relative);
}

function isStaticAsset(request, relative) {
  return ASSET_DESTINATIONS.has(request.destination) || ASSET_PREFIXES.test(relative);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES.map((file) => new Request(`${BASE}${file}`, { cache: 'reload' }))))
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
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function handleNavigation(event, request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(SHELL_CACHE)
          .then((cache) => cache.put(INDEX_URL, copy))
          .catch(() => undefined),
      );
      return response;
    }
    const cached = await caches.match(INDEX_URL);
    return cached || response;
  } catch (err) {
    const cached = await caches.match(INDEX_URL);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request).then((response) => {
    if (response.status === 200 && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  });
  if (cached) {
    event.waitUntil(network.catch(() => undefined));
    return cached;
  }
  try {
    return await network;
  } catch (err) {
    const shellCopy = await caches.match(request);
    if (shellCopy) return shellCopy;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!isCacheablePath(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event, request));
    return;
  }

  const relative = relativePath(url.pathname);
  if (relative === 'sw.js') return;
  // Never serve stale manifest/content JSON from cache; versioned tile URLs (?v=<world_version>) are safe to cache.
  if (relative === 'world/manifest.json' || relative === 'world/content.json') return;
  if (relative.startsWith('world/') && !url.searchParams.has('v')) return;
  if (relative.startsWith('models/') && !url.searchParams.has('v')) return;
  // Range requests (audio seeking) and partial responses bypass the cache.
  if (request.headers.has('range')) return;
  if (isStaticAsset(request, relative)) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});
