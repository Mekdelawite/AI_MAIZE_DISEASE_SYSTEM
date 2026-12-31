const SHELL_CACHE = 'maizecare-shell-v4';
const FARMER_CACHE = 'maizecare-farmer-offline-v1';
const LEGACY_SHELL_CACHES = [
  'maizecare-shell-v1',
  'maizecare-shell-v2',
  'maizecare-shell-v3',
];
const MODEL_CACHE = 'maizecare-maize-model-v1';
const VALIDITY_MODEL_CACHE = 'maizecare-maize-validity-model-v1';
const CORE_ASSETS = '__MAIZECARE_CORE_ASSETS__';
const FARMER_ASSETS = '__MAIZECARE_FARMER_ASSETS__';

const MODEL_ASSETS = [
  'models/maize/model.json',
  'models/maize/group1-shard1of3.bin',
  'models/maize/group1-shard2of3.bin',
  'models/maize/group1-shard3of3.bin',
];

const VALIDITY_MODEL_ASSETS = [
  'models/maize-validity-graph/model.json',
  'models/maize-validity-graph/group1-shard1of3.bin',
  'models/maize-validity-graph/group1-shard2of3.bin',
  'models/maize-validity-graph/group1-shard3of3.bin',
];

const scopeRoot = new URL('./', self.registration.scope);
const indexUrl = new URL('index.html', scopeRoot);

function cacheKey(url) {
  const normalized = new URL(url, self.registration.scope);
  normalized.search = '';
  normalized.hash = '';
  return normalized.href;
}

async function cacheShellResponse(response) {
  if (!response || !response.ok) throw new Error('Unable to cache the MaizeCare app entry page.');
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(scopeRoot.href, response.clone());
  await cache.put(indexUrl.href, response.clone());
}

async function cacheAssets(cache, fileNames) {
  await Promise.all(fileNames.map(async (fileName) => {
    const url = new URL(fileName, scopeRoot).href;
    const key = cacheKey(url);
    if (await cache.match(key)) return;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Unable to cache required app asset: ${fileName}`);
    await cache.put(key, response);
  }));
}

async function cacheModelAssets(cacheName, fileNames) {
  const cache = await caches.open(cacheName);
  await cacheAssets(cache, fileNames);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const entryResponse = await fetch(indexUrl.href, { cache: 'reload' }).catch(() => fetch(scopeRoot.href));
    await cacheShellResponse(entryResponse);
    await cacheAssets(cache, CORE_ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // User diagnoses and profiles live in IndexedDB/local storage, not these
    // shared build-asset caches. Model caches are deliberately retained.
    await Promise.all(LEGACY_SHELL_CACHES.map((cacheName) => caches.delete(cacheName)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'PREPARE_FARMER_OFFLINE') return;
  const sourceUrl = event.source && 'url' in event.source ? event.source.url : '';
  if (!sourceUrl || new URL(sourceUrl).origin !== self.location.origin) return;

  const replyPort = event.ports?.[0];
  event.waitUntil((async () => {
    try {
      await cacheAssets(await caches.open(FARMER_CACHE), FARMER_ASSETS);
      await Promise.all([
        cacheModelAssets(MODEL_CACHE, MODEL_ASSETS),
        cacheModelAssets(VALIDITY_MODEL_CACHE, VALIDITY_MODEL_ASSETS),
      ]);
      replyPort?.postMessage({ type: 'FARMER_OFFLINE_READY' });
    } catch (error) {
      replyPort?.postMessage({
        type: 'FARMER_OFFLINE_FAILED',
        message: error instanceof Error ? error.message : 'Offline resources could not be cached.',
      });
    }
  })());
});

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      const parsed = event.data ? event.data.json() : {};
      payload = parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      payload = {};
    }

    const body = typeof payload.body === 'string' && payload.body
      ? payload.body
      : 'A new farm update is ready. Open MaizeCare AI to view it.';
    const requestedUrl = typeof payload.url === 'string'
      ? new URL(payload.url, self.location.origin)
      : new URL('/farmer/dashboard', self.location.origin);
    const targetUrl = requestedUrl.origin === self.location.origin &&
      requestedUrl.pathname.startsWith('/farmer/')
      ? requestedUrl.href
      : new URL('/farmer/dashboard', self.location.origin).href;

    await self.registration.showNotification('MaizeCare AI', {
      body,
      icon: new URL('maizecare-icon-192.png', scopeRoot).href,
      badge: new URL('maizecare-icon-192.png', scopeRoot).href,
      data: { url: targetUrl },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const requestedUrl = typeof event.notification.data?.url === 'string'
      ? new URL(event.notification.data.url, self.location.origin)
      : new URL('/farmer/dashboard', self.location.origin);
    const targetUrl = requestedUrl.origin === self.location.origin &&
      requestedUrl.pathname.startsWith('/farmer/')
      ? requestedUrl.href
      : new URL('/farmer/dashboard', self.location.origin).href;
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      const navigatedClient = await client.navigate(targetUrl);
      await (navigatedClient || client).focus();
      return;
    }
    await self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/')
  ) return;

  const modelCacheName = url.pathname.includes('/models/maize-validity-graph/')
    ? VALIDITY_MODEL_CACHE
    : url.pathname.includes('/models/maize/')
      ? MODEL_CACHE
      : null;

  if (modelCacheName) {
    event.respondWith((async () => {
      const cache = await caches.open(modelCacheName);
      const key = cacheKey(request.url);
      const cached = await cache.match(key);
      if (cached) return cached;
      return fetch(request);
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.status !== 404) return response;
      } catch {
        // SPA routes use the same cached login shell while offline.
      }

      const cache = await caches.open(SHELL_CACHE);
      return (
        (await cache.match(scopeRoot.href)) ||
        (await cache.match(indexUrl.href)) ||
        Response.error()
      );
    })());
    return;
  }

  if (!['script', 'style', 'worker', 'image'].includes(request.destination)) return;
  event.respondWith((async () => {
    const urlKey = cacheKey(request.url);
    const coreCache = await caches.open(SHELL_CACHE);
    const coreResponse = await coreCache.match(urlKey);
    if (coreResponse) return coreResponse;

    const farmerCache = await caches.open(FARMER_CACHE);
    const farmerResponse = await farmerCache.match(urlKey);
    if (farmerResponse) return farmerResponse;

    return fetch(request);
  })());
});
