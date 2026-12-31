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
    const wanted: Record<string, string> = await response.clone().json()
    const files = Object.keys(wanted)
    const have = new Set((await cache.keys()).map((r) => r.url))
    const missing = files.map((f) => `data/${f}`).filter((f) => !have.has(new URL(f, location.href).href))
    const before = await olderCaches()
    let done = files.length - missing.length
    if (missing.length) report('loading', Math.floor((100 * done) / files.length))
    const worker = async () => {
      for (let file = missing.pop(); file; file = missing.pop()) {
        const kept = await before.find((c) => c.same(file, wanted))?.cache.match(file)
        const answer = kept ?? (await fetch(file))
        if (!answer.ok) throw new Error(`${answer.status} ${file}`)
        await cache.put(file, answer)
        report('loading', Math.floor((100 * ++done) / files.length))
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    // القائمة تُحفظ آخر شيء.
    await cache.put(list, response)
    await Promise.all(before.map((c) => caches.delete(c.name)))
    report('ready', 100)
  } catch (error) {
    console.error(error)
    report('failed')
  } finally {
    running = false
  }
}

/** ملفات النسخة السابقة. ننقل منها ما لم يتغير، ثم تُحذف بعد اكتمال الجديدة. */
async function olderCaches() {
  const names = (await caches.keys()).filter((name) => name.startsWith('tamarini-data-') && name !== DATA_CACHE)
  return Promise.all(
    names.map(async (name) => {
      const cache = await caches.open(name)
      const list = await (await cache.match('data/files.json'))?.json()
      // أول نسخة منشورة كانت قائمتها أسماء بلا بصمات، ولم يتغير بعدها أي ملف منها.
      const same = (file: string, wanted: Record<string, string>) => {
        const path = file.slice('data/'.length)
        return Boolean(list) && (Array.isArray(list) || list[path] === wanted[path])
      }
      return { name, cache, same }
    }),
  )
}

/** يسجل التطبيق للعمل بدون نت، وينادي `updated` لما تنزل نسخة أجدد من المفتوحة. */
export async function register(updated: () => void) {
  if (!('serviceWorker' in navigator)) return
  // أول مرة يتفعّل فيها ليست تحديثا.
  let had = Boolean(navigator.serviceWorker.controller)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had) updated()
    had = true
  })
  try {
    const registration = await navigator.serviceWorker.register('sw.js')
    if (installed()) await navigator.storage?.persist?.()
    // المتصفح يتأخر أحيانا في ملاحظة التحديث، فنسأل عنه مع كل فتحة. بدون نت يفشل بصمت.
    let asked = Date.now()
    // الآيفون يرجّع التطبيق من الخلفية بدون ما يفتحه من جديد، فنسأل مع كل رجعة أيضا.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - asked < 60_000) return
      asked = Date.now()
      void registration.update().catch(() => {})
    })
    if (navigator.serviceWorker.controller) await registration.update().catch(() => {})
  } catch (error) {
    console.error(error)
  }
}
