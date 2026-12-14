/* ChronoCampus service worker.

   Its first job is to make the app installable: Chrome and Edge offer "Install
   app" — from the address bar, from the three-dot menu, from a right-click on
   the page — only when a same-origin worker is registered and answers fetches,
   and Safari's Add to Home Screen behaves better with one too.

   Its second job is to be boring. This is a school's operating picture; a
   timetable served from a stale cache is worse than one that took two hundred
   milliseconds longer to arrive. So:

   - Navigations are network-first. The shell comes from the network whenever
     the network exists, and the cache is only what a reader falls back to when
     it does not.
   - Other same-origin GETs are stale-while-revalidate: the copy the reader
     already has is returned immediately and refreshed behind them, which is
     where an installed app gets its speed.
   - The cache is one named bucket per build. On activate, every older bucket is
     deleted, so an install cannot accumulate a graveyard of past bundles and a
     deploy cannot leave a reader holding last week's JavaScript.

   There is no push, no background sync and no request rewriting here. It is the
   thing the install prompt asks for and nothing more. */

const CACHE = 'chronocampus-v1'
const SHELL = ['/']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

/* A page that has just loaded a new build can ask the waiting worker to take
   over, so a refresh is never needed to pick up a deploy. */
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
          return response
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('/')))
    )
    return
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const fresh = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => hit)
      return hit || fresh
    })
  )
})
