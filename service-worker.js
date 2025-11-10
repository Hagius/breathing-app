/**
 * Hagius Breathing - Service Worker
 * Advanced PWA caching with optimized strategies
 */

const CACHE_VERSION = 'v2.0.0';
const CACHE_NAME = `hagius-breathing-${CACHE_VERSION}`;

// Static assets for immediate caching
const STATIC_CACHE = `${CACHE_NAME}-static`;
const DYNAMIC_CACHE = `${CACHE_NAME}-dynamic`;
const IMAGE_CACHE = `${CACHE_NAME}-images`;
const AUDIO_CACHE = `${CACHE_NAME}-audio`;

// Assets to precache on install
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './logo.png',
  './monogram.png'
];

// Audio files for audio cache
const AUDIO_ASSETS = [
  './sounds/chime-inhale.mp3',
  './sounds/chime-hold.mp3',
  './sounds/chime-exhale.mp3'
];

// Icon files for image cache
const IMAGE_ASSETS = [
  './icons/icon-72x72.png',
  './icons/icon-96x96.png',
  './icons/icon-128x128.png',
  './icons/icon-144x144.png',
  './icons/icon-152x152.png',
  './icons/icon-192x192.png',
  './icons/icon-384x384.png',
  './icons/icon-512x512.png'
];

// Maximum cache sizes
const MAX_CACHE_SIZE = {
  [DYNAMIC_CACHE]: 50,
  [IMAGE_CACHE]: 30,
  [AUDIO_CACHE]: 10
};

// Cache size management
const limitCacheSize = (cacheName, maxSize) => {
  caches.open(cacheName).then(cache => {
    cache.keys().then(keys => {
      if (keys.length > maxSize) {
        // Delete oldest entries
        cache.delete(keys[0]).then(() => limitCacheSize(cacheName, maxSize));
      }
    });
  });
};

/**
 * Install Event - Precache critical assets
 */
self.addEventListener('install', (event) => {
  console.log('[ServiceWorker] Installing...');

  event.waitUntil(
    Promise.all([
      // Cache static assets
      caches.open(STATIC_CACHE).then(cache => {
        console.log('[ServiceWorker] Precaching static assets');
        return cache.addAll(PRECACHE_ASSETS);
      }),
      // Cache audio files
      caches.open(AUDIO_CACHE).then(cache => {
        console.log('[ServiceWorker] Precaching audio assets');
        return cache.addAll(AUDIO_ASSETS);
      }),
      // Cache images
      caches.open(IMAGE_CACHE).then(cache => {
        console.log('[ServiceWorker] Precaching image assets');
        return cache.addAll(IMAGE_ASSETS);
      })
    ])
    .then(() => {
      console.log('[ServiceWorker] Install complete');
      // Skip waiting to activate immediately
      return self.skipWaiting();
    })
    .catch(err => {
      console.error('[ServiceWorker] Install failed:', err);
    })
  );
});

/**
 * Activate Event - Clean up old caches
 */
self.addEventListener('activate', (event) => {
  console.log('[ServiceWorker] Activating...');

  event.waitUntil(
    caches.keys()
      .then(cacheNames => {
        return Promise.all(
          cacheNames.map(cacheName => {
            // Delete caches that don't match current version
            if (cacheName.startsWith('hagius-breathing-') && cacheName !== STATIC_CACHE &&
                cacheName !== DYNAMIC_CACHE && cacheName !== IMAGE_CACHE && cacheName !== AUDIO_CACHE) {
              console.log('[ServiceWorker] Deleting old cache:', cacheName);
              return caches.delete(cacheName);
            }
          })
        );
      })
      .then(() => {
        console.log('[ServiceWorker] Activation complete');
        // Take control of all pages immediately
        return self.clients.claim();
      })
  );
});

/**
 * Fetch Event - Serve from cache with intelligent strategies
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Skip chrome extension requests
  if (url.protocol === 'chrome-extension:') {
    return;
  }

  // Determine strategy based on resource type
  if (request.destination === 'image') {
    event.respondWith(cacheFirstStrategy(request, IMAGE_CACHE));
  } else if (request.url.includes('/sounds/')) {
    event.respondWith(cacheFirstStrategy(request, AUDIO_CACHE));
  } else if (request.destination === 'document' || request.url.endsWith('.html')) {
    event.respondWith(networkFirstStrategy(request, STATIC_CACHE));
  } else {
    event.respondWith(staleWhileRevalidateStrategy(request, DYNAMIC_CACHE));
  }
});

/**
 * Cache First Strategy - Best for images and audio
 * Checks cache first, falls back to network
 */
const cacheFirstStrategy = async (request, cacheName) => {
  try {
    const cache = await caches.open(cacheName);
    const cachedResponse = await cache.match(request);

    if (cachedResponse) {
      return cachedResponse;
    }

    // Not in cache, fetch from network
    const networkResponse = await fetch(request);

    // Cache the new response
    if (networkResponse && networkResponse.status === 200) {
      cache.put(request, networkResponse.clone());
      limitCacheSize(cacheName, MAX_CACHE_SIZE[cacheName]);
    }

    return networkResponse;
  } catch (error) {
    console.error('[ServiceWorker] Cache first strategy failed:', error);

    // Return offline fallback if available
    return caches.match('./index.html');
  }
};

/**
 * Network First Strategy - Best for HTML documents
 * Tries network first, falls back to cache
 */
const networkFirstStrategy = async (request, cacheName) => {
  try {
    // Try network first with timeout
    const networkResponse = await Promise.race([
      fetch(request),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Network timeout')), 3000)
      )
    ]);

    // Cache the successful response
    if (networkResponse && networkResponse.status === 200) {
      const cache = await caches.open(cacheName);
      cache.put(request, networkResponse.clone());
    }

    return networkResponse;
  } catch (error) {
    // Network failed, try cache
    const cachedResponse = await caches.match(request);

    if (cachedResponse) {
      return cachedResponse;
    }

    // Return offline fallback
    return caches.match('./index.html');
  }
};

/**
 * Stale While Revalidate Strategy - Best for CSS, JS
 * Serves from cache immediately, updates cache in background
 */
const staleWhileRevalidateStrategy = async (request, cacheName) => {
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);

  // Fetch from network in background
  const fetchPromise = fetch(request)
    .then(networkResponse => {
      // Update cache with fresh response
      if (networkResponse && networkResponse.status === 200) {
        cache.put(request, networkResponse.clone());
        limitCacheSize(cacheName, MAX_CACHE_SIZE[cacheName]);
      }
      return networkResponse;
    })
    .catch(error => {
      console.error('[ServiceWorker] Background fetch failed:', error);
    });

  // Return cached response immediately, or wait for network
  return cachedResponse || fetchPromise;
};

/**
 * Background Sync - For future offline functionality
 */
self.addEventListener('sync', (event) => {
  console.log('[ServiceWorker] Background sync triggered');

  if (event.tag === 'sync-data') {
    event.waitUntil(
      // Implement sync logic here
      Promise.resolve()
    );
  }
});

/**
 * Push Notifications - For future notification features
 */
self.addEventListener('push', (event) => {
  console.log('[ServiceWorker] Push notification received');

  const options = {
    body: event.data ? event.data.text() : 'Time for your breathing session!',
    icon: './icons/icon-192x192.png',
    badge: './icons/icon-96x96.png',
    vibrate: [100, 50, 100],
    data: {
      dateOfArrival: Date.now(),
      primaryKey: 1
    }
  };

  event.waitUntil(
    self.registration.showNotification('Hagius Breathing', options)
  );
});

/**
 * Message Handler - For communication with the app
 */
self.addEventListener('message', (event) => {
  console.log('[ServiceWorker] Message received:', event.data);

  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  // Clear all caches on demand
  if (event.data && event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then(cacheNames => {
        return Promise.all(
          cacheNames.map(cacheName => caches.delete(cacheName))
        );
      })
    );
  }
});

console.log('[ServiceWorker] Loaded successfully');
