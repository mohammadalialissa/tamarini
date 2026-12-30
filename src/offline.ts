declare const DATA_CACHE: string

export const installed = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export const isApplePhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

export type Progress = { state: 'off' | 'loading' | 'ready' | 'failed'; percent: number }
export const progress: Progress = { state: 'off', percent: 0 }

let running = false

/** ينزّل كل حركات الجدول مرة واحدة، حتى يشتغل التطبيق في النادي بدون نت. */
export async function download(changed: () => void) {
  if (running || !('caches' in window)) return
  running = true
  const report = (state: Progress['state'], percent = progress.percent) => {
    if (state === progress.state && percent === progress.percent) return
    Object.assign(progress, { state, percent })
    changed()
  }
  try {
    const cache = await caches.open(DATA_CACHE)
    const list = 'data/files.json'
    const response = (await cache.match(list)) ?? (await fetch(list))
    if (!response.ok) throw new Error(String(response.status))
    const files: string[] = await response.clone().json()
    const have = new Set((await cache.keys()).map((r) => r.url))
    const missing = files.map((f) => `data/${f}`).filter((f) => !have.has(new URL(f, location.href).href))
    let done = files.length - missing.length
    if (missing.length) report('loading', Math.floor((100 * done) / files.length))
    const worker = async () => {
      for (let file = missing.pop(); file; file = missing.pop()) {
        const answer = await fetch(file)
        if (!answer.ok) throw new Error(`${answer.status} ${file}`)
        await cache.put(file, answer)
        report('loading', Math.floor((100 * ++done) / files.length))
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    // القائمة تُحفظ آخر شيء.
    await cache.put(list, response)
    report('ready', 100)
  } catch (error) {
    console.error(error)
    report('failed')
  } finally {
    running = false
  }
}

export async function register() {
  if (!('serviceWorker' in navigator)) return
  try {
    await navigator.serviceWorker.register('sw.js')
    if (installed()) await navigator.storage?.persist?.()
  } catch (error) {
    console.error(error)
  }
}
