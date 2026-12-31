import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { SLIP_WIDTH, isSlip, joinPieces } from './inbody.ts'
import type { Word } from './words.ts'

const base = new URL('data/ocr/pdf/', document.baseURI).href
GlobalWorkerOptions.workerSrc = `${base}worker.js`

export interface Page {
  /** الكلمات المكتوبة كنص داخل الملف. فاضية إذا كانت الصفحة صورة ممسوحة. */
  words: Word[]
  picture(): Promise<Blob>
}

/** أول صفحات الملف. يرمي PasswordException إذا كان الملف مقفولا. */
export async function openPdf(file: Blob) {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: base, enableXfa: false })
  const doc = await task.promise
  const pages: Page[] = []
  for (let n = 1; n <= Math.min(doc.numPages, 4); n++) {
    const page = await doc.getPage(n)
    const size = page.getViewport({ scale: 1 })
    const words: Word[] = []
    // الصفحة المدوّرة مواقع كلماتها مدوّرة، فتُقرأ كصورة.
    const items = page.rotate ? [] : (await page.getTextContent()).items
    for (const item of items) {
      if (!('str' in item) || !item.str.trim()) continue
      const [x, y] = size.convertToViewportPoint(item.transform[4], item.transform[5])
      const h = item.height || Math.hypot(item.transform[2], item.transform[3])
      const each = item.width / item.str.length
      for (const match of item.str.matchAll(/\S+/g)) {
        const [from, to] = [each * match.index, each * (match.index + match[0].length)]
        const [x0, x1] = item.dir === 'rtl' ? [x + item.width - to, x + item.width - from] : [x + from, x + to]
        words.push({ text: match[0].normalize('NFKC'), x0, x1, y0: y - 0.8 * h, y1: y })
      }
    }
    pages.push({
      words: joinPieces(words),
      picture: async () => {
        const [short, long] = [size.width, size.height].sort((a, b) => a - b)
        const viewport = page.getViewport({ scale: isSlip(short, long) ? Math.min(SLIP_WIDTH / short, 8000 / long) : 2400 / long })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport, background: '#fff' }).promise
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92))
        canvas.width = canvas.height = 0
        if (!blob) throw new Error('canvas')
        return blob
      },
    })
  }
  return { pages, close: () => task.destroy() }
}
