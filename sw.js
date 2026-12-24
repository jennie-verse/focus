// Keep VERSION in step with APP_BUILD in ./src/version.js.
const VERSION = '2026.12.23-audit2'
const CACHE = `focus-${VERSION}`

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/app.css',
  './assets/fonts/lexend-400.woff2',
  './assets/fonts/lexend-700.woff2',
  './src/app.js',
  './src/version.js',
  './src/model.js',
  './src/stats.js',
  './src/storage.js',
  './src/sync.js',
  './src/journal.js',
  './src/journal-record.js',
  './src/ui.js',
  './src/icons.js',
  './src/timer-screen.js',
  './src/settings-screen.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
]

// Shared modules live in another repository but on the same origin, so they
// can be cached. Added one by one rather than with addAll: a single failure
// there must not stop the whole app from installing.
const OPTIONAL_ASSETS = [
  '../shared/v2/sync.js',
  '../shared/v2/journal.js',
]

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    // cache: 'reload' bypasses the browser's own HTTP cache — without it, a
    // recently-visited asset can still be HTTP-cache-fresh and get copied
    // straight into the new versioned CACHE unchanged, silently defeating
    // the whole point of bumping VERSION on a real edit.
    await Promise.all(CORE_ASSETS.map(async (path) => {
      const response = await fetch(new URL(path, self.registration.scope), { cache: 'reload' })
      if (!response.ok) throw new Error(`Missing app asset: ${path}`)
      await cache.put(path, response)
    }))
    await Promise.all(OPTIONAL_ASSETS.map(async (path) => {
      try {
        const response = await fetch(new URL(path, self.registration.scope), { cache: 'reload' })
        if (response.ok) await cache.put(path, response)
      } catch { /* the fetch handler caches it on a later run */ }
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('focus-') && key !== CACHE).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  // Cross-origin requests (Sync/Journal talk to https://api.github.com) are
  // left entirely alone — answering those from cache would let reads fail
  // while writes still went through, corrupting a merge.
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Opening the app (with or without ?task=…) always resolves to the installed
  // index.html, so the text in the address is never stored. Any other page goes
  // to the network untouched.
  const isPage = request.mode === 'navigate'
  const scopePath = new URL(self.registration.scope).pathname
  const isShell = isPage && (url.pathname === scopePath || url.pathname === `${scopePath}index.html`)
  if (isPage && !isShell) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    // A build is served as installed. A new one arrives as a whole with a new sw.js.
    const cached = await cache.match(isShell ? './index.html' : request)
    if (cached) return cached
    try {
      const response = await fetch(request)
      if (!isPage && !url.search && response.ok && response.type === 'basic') {
        event.waitUntil(cache.put(request, response.clone()).catch(() => {}))
      }
      return response
    } catch {
      return Response.error()
    }
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = clientList.find((client) => client.url.startsWith(self.registration.scope))
    if (existing) {
      await existing.focus()
      return
    }
    await self.clients.openWindow(self.registration.scope)
  })())
})
