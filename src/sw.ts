declare const DATA_CACHE: string
declare const SHELL_CACHE: string
declare const SHELL: string[]

interface Work extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchWork extends Work { request: Request; respondWith(p: Promise<Response>): void }
const worker = self as unknown as {
  clients: { claim(): Promise<void> }
  registration: { scope: string }
  addEventListener(type: string, listener: (event: never) => void): void
}

worker.addEventListener('install', (event: Work) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))))
})

worker.addEventListener('activate', (event: Work) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('tamarini-') && name !== SHELL_CACHE && name !== DATA_CACHE) await caches.delete(name)
      }
      await worker.clients.claim()
    })(),
  )
})

worker.addEventListener('fetch', (event: FetchWork) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(worker.registration.scope)) return
  event.respondWith(answer(request))
})

async function answer(request: Request) {
  const isData = request.url.startsWith(`${worker.registration.scope}data/`)
  const cache = await caches.open(isData ? DATA_CACHE : SHELL_CACHE)
  const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })
  return hit ?? fetch(request)
}
