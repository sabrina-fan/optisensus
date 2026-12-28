export const dynamic = 'force-static'

const worker = `
// Only the public editor shell and its hashed assets are available offline.
// Never cache the authenticated canvas page, API responses or model downloads.
const shell = '/ic-001/canvas/director-offline'
const cacheName = 'ic-director-shell-v1'
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && url.pathname === '/ic-001/canvas') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheName)
        return (await cache.match(shell)) ?? Response.error()
      }),
    )
  } else if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(cacheName).then(async (cache) => (await cache.match(request)) ?? fetch(request)),
    )
  }
})
`

export function GET() {
  return new Response(worker, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' },
  })
}
