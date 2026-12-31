import type { Worker } from 'tesseract.js'
import { METRICS, SLIP_WIDTH, found, isSlip, readSheet, type Reading } from './inbody.ts'
import type { Word } from './words.ts'

/** عنصر الصورة يفتح كل الصيغ اللي يعرفها الجوال، ويعدل اتجاهها. */
async function decode(file: Blob) {
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
  } finally {
    URL.revokeObjectURL(image.src)
  }
  return image
}

/** صورة رمادية بإضاءة متساوية. الظل على الورقة أكثر ما يُفشل القراءة. */
async function prepare(file: Blob, zoom = 1) {
  const image = await decode(file)
  const [short, long] = [image.naturalWidth, image.naturalHeight].sort((a, b) => a - b)
  // الإيصال الطويل يُقاس بعرضه، وإلا صغر خطه لين يختفي.
  const scale = zoom * (isSlip(short, long) ? Math.min(SLIP_WIDTH / short, 8000 / long) : Math.min(3400, Math.max(2200, long)) / long)
  const canvas = document.createElement('canvas')
  const [W, H] = [(canvas.width = Math.round(image.naturalWidth * scale)), (canvas.height = Math.round(image.naturalHeight * scale))]
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, W, H)
  const pixels = ctx.getImageData(0, 0, W, H)
  const { data } = pixels
  const gray = new Uint8Array(W * H)
  for (let i = 0; i < gray.length; i++) gray[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8
  // لون الورق في كل مربع هو أفتح ما فيه تقريبا.
  const cell = 40
  const [gw, gh] = [Math.ceil(W / cell) + 1, Math.ceil(H / cell) + 1]
  const paper = new Float32Array(gw * gh)
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const count = new Uint32Array(256)
    let n = 0
    for (let y = Math.max(0, (gy - 1) * cell); y < Math.min(H, (gy + 1) * cell); y += 3) for (let x = Math.max(0, (gx - 1) * cell); x < Math.min(W, (gx + 1) * cell); x += 3) {
      count[gray[y * W + x]]++
      n++
    }
    let left = n * 0.12
    let v = 255
    while (v > 40 && (left -= count[v]) > 0) v--
    paper[gy * gw + gx] = v
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [fx, fy] = [x / cell, y / cell]
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
    const [ax, ay] = [fx - ix, fy - iy]
    const at = iy * gw + ix
    const white = (paper[at] * (1 - ax) + paper[at + 1] * ax) * (1 - ay) + ((paper[at + gw] ?? paper[at]) * (1 - ax) + (paper[at + gw + 1] ?? paper[at]) * ax) * ay
    const v = Math.max(0, Math.min(255, ((gray[y * W + x] / white - 0.35) / 0.6) * 255))
    const i = 4 * (y * W + x)
    data[i] = data[i + 1] = data[i + 2] = v
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

async function words(worker: Worker, canvas: HTMLCanvasElement): Promise<Word[]> {
  const { data } = await worker.recognize(canvas, { rotateAuto: true }, { blocks: true, text: false })
  return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map(({ text, bbox }) => ({ text, ...bbox }))
}

const complete = (r: Reading) => ['w', 'm', 'f'].every((id) => id in r.values)
/** الحسبة أكدت الأرقام الأساسية، فلا داعي لقراءة ثانية. */
const certain = (r: Reading) => complete(r) && !r.unsure.includes('w') && !r.unsure.includes('f') && found(r) > 11
const rank = (r: Reading) => 2 * (found(r) + Object.keys(r.parts).length) - r.unsure.length - r.doubt.length
/** كل ما يطبعه الإيصال: لا يطبع المعادن ولا الخصر. */
const SLIP_FIELDS = METRICS.map((m) => m.id).filter((id) => id !== 'mineral' && id !== 'whr')

/** يقرأ الورقة داخل الجوال، صورة أو PDF. لا تُرسل ولا تُحفظ. */
export async function scan(file: Blob, step: (percent: number) => void, show: (page: Blob) => void): Promise<Reading> {
  if (!(await file.slice(0, 1024).text()).includes('%PDF-')) {
    show(file)
    return scanImage(file, step)
  }
  const { openPdf } = await import('./pdf.ts')
  const { pages, close } = await openPdf(file)
  try {
    // الأرقام المكتوبة كنص أدق من قراءة الصورة.
    const written = pages.map((page) => ({ page, reading: readSheet(page.words) })).sort((a, b) => rank(b.reading) - rank(a.reading))
    const { page, reading } = written[0]
    if (complete(reading)) {
      await page.picture().then(show, (error) => console.warn(error))
      return reading
    }
    let best = reading
    for (const { page } of written.slice(0, 2)) {
      const picture = await page.picture()
      show(picture)
      const read = await scanImage(picture, step)
      if (rank(read) > rank(best)) best = read
      if (complete(best)) break
    }
    return best
  } finally {
    void close()
  }
}

async function scanImage(file: Blob, step: (percent: number) => void): Promise<Reading> {
  const { default: Tesseract } = await import('tesseract.js')
  const base = new URL('data/ocr/', document.baseURI).href
  let [offset, span] = [0, 45]
  const open = (lang: string) =>
    Tesseract.createWorker(lang, 1, {
      workerPath: `${base}worker.min.js`, workerBlobURL: false,
      corePath: `${base}tesseract-core-simd-lstm.wasm.js`, langPath: base.replace(/\/$/, ''), cacheMethod: 'none',
      logger: (m) => { if (m.status === 'recognizing text') step(Math.round(offset + span * m.progress)) },
    })
  let canvas = await prepare(file)
  const mode = { tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT, user_defined_dpi: '250' }
  step(4)
  let worker = await open('eng')
  try {
    await worker.setParameters(mode)
    const english = await words(worker, canvas)
    const first = readSheet(english)
    if (certain(first)) return first
    // قراءة ثانية بالعربي: المسميات العربية منها، والأرقام من الاثنتين.
    await worker.terminate()
    offset = 50
    worker = await open('ara')
    await worker.setParameters(mode)
    const arabic = await words(worker, canvas)
    const second = readSheet(english, arabic)
    const best = rank(second) > rank(first) ? second : first
    // الإيصال خطه صغير، فقراءة ثالثة بحجم ثاني تكمل الناقص وتحسم المختلف عليه.
    const [short, long] = [canvas.width, canvas.height].sort((a, b) => a - b)
    if (!best.slip && !isSlip(short, long)) return best
    if (best.slip && SLIP_FIELDS.every((id) => id in best.values) && Object.keys(best.parts).length > 9 && !best.unsure.length && !best.doubt.length) return best
    await worker.terminate()
    ;[offset, span] = [95, 4]
    const zoom = 0.85
    canvas.width = canvas.height = 0
    canvas = await prepare(file, zoom)
    worker = await open('eng')
    await worker.setParameters(mode)
    const again = (await words(worker, canvas)).map((w) => ({ text: w.text, x0: w.x0 / zoom, x1: w.x1 / zoom, y0: w.y0 / zoom, y1: w.y1 / zoom }))
    const third = readSheet(english, arabic, again)
    return rank(third) >= rank(best) ? third : best
  } finally {
    await worker.terminate()
    canvas.width = canvas.height = 0
  }
}
