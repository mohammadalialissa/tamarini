declare const DATA_CACHE: string
declare const SHELL_CACHE: string
declare const SHELL: string[]

interface Work extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchWork extends Work { request: Request; respondWith(p: Promise<Response>): void }
const worker = self as unknown as {
  clients: { claim(): Promise<void> }
  registration: { scope: string }
  skipWaiting(): Promise<void>
  addEventListener(type: string, listener: (event: never) => void): void
}

// التحديث يتفعّل أول ما ينزل. الصفحة المفتوحة تكمّل بملفات نسختها، والفتحة الجاية تأخذ الجديدة.
worker.addEventListener('install', (event: Work) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => worker.skipWaiting()),
  )
})

worker.addEventListener('activate', (event: Work) => event.waitUntil(worker.clients.claim()))

worker.addEventListener('fetch', (event: FetchWork) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(worker.registration.scope)) return
  if (request.mode === 'navigate') event.waitUntil(dropOldShells())
  event.respondWith(answer(request))
})

/** فتحة جديدة تعني أن الصفحة القديمة راحت. حركات النسخة السابقة ينقلها التطبيق (offline.ts). */
async function dropOldShells() {
  for (const name of await caches.keys()) {
    if (name.startsWith('tamarini-shell-') && name !== SHELL_CACHE) await caches.delete(name)
  }
}

async function answer(request: Request) {
  const isData = request.url.startsWith(`${worker.registration.scope}data/`)
  const cache = await caches.open(isData ? DATA_CACHE : SHELL_CACHE)
  const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })
  if (hit) return hit
  // ملف من النسخة السابقة: ما تطلبه صفحتها المفتوحة، أو حركة لم تُنقل بعد وما فيه نت.
  const old = await caches.match(request, { ignoreSearch: true })
  if (old && !isData) return old
  try {
    return await fetch(request)
  } catch (error) {
    if (old) return old
    throw error
  }
}
