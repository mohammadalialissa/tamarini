/** يستخرج أرقام ورقة إن بدي من الكلمات المقروءة وأماكنها. لا يعتمد على المتصفح، حتى يُختبر وحده. */

export type Metric = 'w' | 'm' | 'f' | 'fm' | 'ffm' | 'bmi' | 'score' | 'vf' | 'bmr' | 'water' | 'protein' | 'mineral' | 'whr'

export interface Info {
  id: Metric
  name: string
  unit: string
  min: number
  max: number
  digits: number
  /** اتجاه التحسن: 1 الزيادة أفضل، -1 النقص أفضل، 0 حسب الهدف. */
  good: 1 | -1 | 0
}

export const METRICS: Info[] = [
  { id: 'w', name: 'الوزن', unit: 'كجم', min: 25, max: 300, digits: 1, good: 0 },
  { id: 'm', name: 'العضلات', unit: 'كجم', min: 8, max: 90, digits: 1, good: 1 },
  { id: 'f', name: 'نسبة الدهون', unit: '%', min: 2, max: 75, digits: 1, good: -1 },
  { id: 'fm', name: 'كتلة الدهون', unit: 'كجم', min: 1, max: 180, digits: 1, good: -1 },
  { id: 'ffm', name: 'الكتلة بدون دهون', unit: 'كجم', min: 18, max: 150, digits: 1, good: 1 },
  { id: 'score', name: 'نقاط إن بدي', unit: 'من 100', min: 20, max: 130, digits: 0, good: 1 },
  { id: 'vf', name: 'دهون البطن الداخلية', unit: 'مستوى', min: 1, max: 40, digits: 0, good: -1 },
  { id: 'bmr', name: 'حرق الجسم في الراحة', unit: 'سعرة', min: 600, max: 4500, digits: 0, good: 1 },
  { id: 'bmi', name: 'مؤشر الكتلة BMI', unit: '', min: 10, max: 70, digits: 1, good: 0 },
  { id: 'water', name: 'ماء الجسم', unit: 'لتر', min: 10, max: 110, digits: 1, good: 0 },
  { id: 'protein', name: 'البروتين', unit: 'كجم', min: 2, max: 40, digits: 1, good: 1 },
  { id: 'mineral', name: 'المعادن', unit: 'كجم', min: 0.8, max: 12, digits: 2, good: 0 },
  { id: 'whr', name: 'الخصر إلى الورك', unit: '', min: 0.5, max: 1.6, digits: 2, good: -1 },
]

export const metric = (id: Metric) => METRICS.find((m) => m.id === id)!

export interface Word { text: string; x0: number; y0: number; x1: number; y1: number }

export interface Reading {
  values: Partial<Record<Metric, number>>
  /** أرقام لم تؤكدها قراءة ثانية أو حسبة، فيراجعها المستخدم. */
  unsure: Metric[]
  date: string | null
}

const PHRASES: [Metric, string][] = [
  ['ffm', 'fat free mass'], ['ffm', 'الكتله الخاليه من الدهون'], ['ffm', 'كتله خاليه من الدهون'],
  ['fm', 'body fat mass'], ['fm', 'كتله الدهون'], ['fm', 'كتله دهون الجسم'], ['fm', 'دهون الجسم كجم'],
  ['f', 'percent body fat'], ['f', 'pbf'], ['f', 'نسبه الدهون'], ['f', 'نسبه دهون الجسم'], ['f', 'النسبه المئويه للدهون'],
  ['m', 'skeletal muscle mass'], ['m', 'smm'], ['m', 'كتله العضلات الهيكليه'], ['m', 'كتله العضل الهيكلي'], ['m', 'العضلات الهيكليه'],
  ['bmi', 'body mass index'], ['bmi', 'bmi'], ['bmi', 'مؤشر كتله الجسم'],
  ['score', 'inbody score'], ['score', 'fitness score'], ['score', 'نقاط inbody'], ['score', 'نقاط'], ['score', 'درجه inbody'], ['score', 'نتيجه inbody'],
  ['vf', 'visceral fat level'], ['vf', 'مستوي الدهون الحشويه'], ['vf', 'مستوي دهون الاحشاء'], ['vf', 'visceral fat'], ['vf', 'level'], ['vf', 'المستوي'], ['vf', 'الدهون الحشويه'],
  ['bmr', 'basal metabolic rate'], ['bmr', 'basal metabolic'], ['bmr', 'معدل الايض'], ['bmr', 'معدل الايض الاساسي'], ['bmr', 'معدل الاستقلاب الاساسي'], ['bmr', 'الايض الاساسي'],
  ['water', 'total body water'], ['water', 'اجمالي ماء الجسم'], ['water', 'اجمالي الماء'], ['water', 'مجموع ماء الجسم'], ['water', 'ماء الجسم'],
  ['protein', 'protein'], ['protein', 'البروتين'], ['protein', 'بروتين'],
  ['mineral', 'minerals'], ['mineral', 'المعادن'], ['mineral', 'الاملاح المعدنيه'], ['mineral', 'معادن'],
  ['whr', 'waist hip ratio'], ['whr', 'نسبه الخصر'], ['whr', 'الخصر الي الورك'],
  ['w', 'weight'], ['w', 'الوزن'],
]
/** «الوزن المستهدف» و«التحكم بالوزن» ليست وزنك الحالي. */
const NOT_WEIGHT = /^(target|ideal|control|loss|gain|المستهدف|المثالي|الهدف|التحكم|ضبط)$/

export const clean = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0640\u200e\u200f]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z\u0621-\u064a]/g, '')

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

const alike = (a: string, b: string) => a === b || (b.length > 3 && Math.abs(a.length - b.length) < 3 && distance(a, b) <= (b.length > 6 ? 2 : 1))
const isArabic = (text: string) => /[\u0621-\u064a]/.test(text)
const middle = (w: Word) => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2, h: w.y1 - w.y0 })

interface Num { value: number; fraction: boolean; at: Word; scale?: boolean; outOf100?: boolean }

const latin = (text: string) =>
  text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[٫,،]/g, '.')

/** الأرقام المفردة فقط. المدى الطبيعي مثل (55.1~74.5) ليس قياسا. */
function numbers(words: Word[]): Num[] {
  const out: Num[] = []
  let open = false
  for (const at of words) {
    const text = latin(at.text)
    const inside = open || /^[([{]/.test(text)
    if (/[([{]/.test(text)) open = true
    if (/[)\]}]/.test(text)) open = false
    if (inside || /\d\s*[~\-–—]\s*\d/.test(text) || /[~]/.test(text)) continue
    if (/^\/\s*100/.test(text)) continue
    const score = /^(\d{2,3})\s*[/|l]\s*100/.exec(text)
    const match = score ?? /^[^\d.]{0,2}(\d{1,4}(?:\.\d{1,2})?)(?:kg|l|kcal|%|كجم|points?)?[^\d]{0,2}$/i.exec(text)
    if (match) out.push({ value: Number(match[1]), fraction: match[1].includes('.'), at, outOf100: Boolean(score) })
  }
  return out
}

/** سجل القياسات السابقة: عدة قيم بفاصلة بعد اسم واحد، والأحدث أبعدها عن الاسم. */
function markHistory(line: Num[], label: Label) {
  const side = line.filter((n) => n.fraction && !n.scale && (label.rtl ? n.at.x1 < label.box.x0 + 4 : n.at.x0 > label.box.x1 - 4))
  if (side.length < 2 || !side.every((n) => Math.abs(n.value / side[0].value - 1) < 0.35)) return new Set<Num>()
  side.sort((a, b) => (label.rtl ? b.at.x0 - a.at.x0 : a.at.x0 - b.at.x0)).pop()
  return new Set(side)
}

/** تدريج الرسم: أربعة أرقام متصاعدة أو أكثر، كلها صحيحة أو أنصاف. */
function markScales(list: Num[]) {
  let run: Num[] = []
  const close = () => {
    if (run.length > 3) for (const n of run) n.scale = true
    run = []
  }
  for (const n of list) {
    if ((n.value * 2) % 1) close()
    else {
      const last = run.at(-1)
      // أرقام التدريج كلها بنفس حجم الخط.
      if (last && (n.value <= last.value || Math.abs(middle(n.at).h / middle(last.at).h - 1) > 0.35)) close()
      else if (run.length > 1) {
        // والمسافات بينها متقاربة، فرقم من العمود الثاني ليس منها.
        const [before, now] = [middle(last!.at).x - middle(run.at(-2)!.at).x, middle(n.at).x - middle(last!.at).x]
        if (now > 2.4 * before) close()
        else if (run.length === 2 && before > 2.4 * now) run.shift()
      }
      run.push(n)
    }
  }
  close()
  return list
}

/** بعض ملفات PDF تخزن كل حرف لحاله، والعربي مقلوبا. نجمع القطع الملتصقة لكلمات حسب أماكنها. */
export function joinPieces(pieces: Word[]): Word[] {
  const lines: Word[][] = []
  for (const piece of [...pieces].sort((a, b) => a.y1 - b.y1)) {
    const line = lines.at(-1)
    if (line && Math.abs(line[0].y1 - piece.y1) < 0.3 * (piece.y1 - piece.y0)) line.push(piece)
    else lines.push([piece])
  }
  const out: Word[] = []
  for (const line of lines) {
    let last: Word | undefined
    for (const piece of line.sort((a, b) => a.x0 - b.x0)) {
      const near = last && piece.x0 - last.x1 < 0.18 * (piece.y1 - piece.y0) && piece.x0 - last.x1 > -0.5 * (piece.y1 - piece.y0)
      const mixed = last && ((isArabic(last.text) && /[a-z\d]/i.test(piece.text)) || (isArabic(piece.text) && /[a-z\d]/i.test(last.text)))
      if (last && near && !mixed) {
        last.text = isArabic(last.text + piece.text) ? piece.text + last.text : last.text + piece.text
        last.x1 = Math.max(last.x1, piece.x1)
        last.y0 = Math.min(last.y0, piece.y0)
      } else out.push((last = { ...piece }))
    }
  }
  return out
}

/** أسطر من مواقع الكلمات، لأن أعمدة الورقة تخلط أسطر القارئ. */
function rows(words: Word[]) {
  const lines: Word[][] = []
  for (const word of [...words].sort((a, b) => middle(a).y - middle(b).y)) {
    const { y, h } = middle(word)
    const line = lines.findLast((l) => {
      const near = l.reduce((a, b) => (Math.abs(middle(b).x - middle(word).x) < Math.abs(middle(a).x - middle(word).x) ? b : a))
      return Math.abs(middle(near).y - y) < 0.55 * Math.max(h, middle(near).h)
    })
    if (line) line.push(word)
    else lines.push([word])
  }
  return lines.map((l) => l.sort((a, b) => a.x0 - b.x0))
}

interface Label { id: Metric; box: Word; rtl: boolean }

function labels(lines: Word[][]): Label[] {
  const found: Label[] = []
  for (const line of lines) {
    for (const rtl of [false, true]) {
      const words = line.map((at) => ({ at, text: clean(at.text) })).filter((w) => w.text && (rtl ? true : !isArabic(w.text)))
      if (rtl) words.reverse()
      const used = new Set<number>()
      for (const [id, phrase] of PHRASES) {
        if (rtl !== isArabic(phrase)) continue
        const parts = phrase.split(' ')
        for (let i = 0; i + parts.length <= words.length; i++) {
          if (used.has(i) || !parts.every((p, j) => alike(words[i + j].text, p))) continue
          if (id === 'w' && [words[i - 1], words[i + 1]].some((n) => n && NOT_WEIGHT.test(n.text))) continue
          const span = words.slice(i, i + parts.length).map((w) => w.at)
          parts.forEach((_, j) => used.add(i + j))
          found.push({ id, rtl, box: { text: phrase, x0: Math.min(...span.map((s) => s.x0)), x1: Math.max(...span.map((s) => s.x1)), y0: Math.min(...span.map((s) => s.y0)), y1: Math.max(...span.map((s) => s.y1)) } })
        }
      }
    }
  }
  return found
}

interface Candidate { value: number; cost: number }

export function readSheet(words: Word[], numeric: Word[] = words): Reading {
  const lines = rows(words)
  const numberLines = rows(numeric).map((line) => markScales(numbers(line)))
  const all = numberLines.flat()
  // «77/100» تُقرأ أحيانا كلمتين بحجمين مختلفين.
  const hundreds = numeric.filter((w) => /^[/|l7]?100$/.test(latin(w.text)))
  for (const n of all) {
    const h = n.at.y1 - n.at.y0
    if (hundreds.some((t) => t !== n.at && t.x0 - n.at.x1 > -0.3 * h && t.x0 - n.at.x1 < 1.5 * h && t.y0 < n.at.y1 && t.y1 > n.at.y0)) n.outOf100 = true
  }
  const width = Math.max(1, ...words.map((w) => w.x1)) - Math.min(...words.map((w) => w.x0), 0)
  const names = labels(lines)
  const seen = new Map<string, number>()
  for (const n of all) if (!n.scale) seen.set(n.value.toFixed(2), (seen.get(n.value.toFixed(2)) ?? 0) + 1)

  const options = new Map<Metric, Candidate[]>()
  for (const info of METRICS) {
    const best = new Map<number, number>()
    for (const label of names.filter((l) => l.id === info.id)) {
      const from = middle(label.box)
      const h = Math.max(from.h, 1)
      const beside = all.filter((n) => Math.abs(middle(n.at).y - from.y) < 0.8 * h)
      const old = markHistory(beside, label)
      for (const n of all) {
        // نقاط الورقة ومستوى الدهون والسعرات ليس لها تدريج، فرقم التدريج هنا غلط أكيد.
        if (n.scale && !info.digits) continue
        const at = middle(n.at)
        let { value } = n
        let cost = 0
        // الفاصلة تضيع أحيانا: 721 بدل 72.1.
        if (value > info.max && info.digits && !n.fraction) {
          value = value / 10 ** info.digits
          cost += 0.35
        }
        if (value < info.min || value > info.max) continue
        const [dx, dy] = [label.rtl ? label.box.x0 - n.at.x1 : n.at.x0 - label.box.x1, at.y - from.y]
        if (Math.abs(dy) < 1.4 * h && dx > -h) cost += 0.9 * (dx / width) + 0.12 * (Math.abs(dy) / h)
        else if (dy > 0 && dy < 6 * h && n.at.x1 > label.box.x0 - 2 * h && n.at.x0 < label.box.x1 + 4 * h) cost += 0.25 + 0.06 * (dy / h)
        else continue
        // تدريج الرسم أعداد صحيحة، والقياس فيه فاصلة.
        if (info.digits && !n.fraction) cost += 0.45
        if (!info.digits && n.fraction) cost += 0.8
        if (n.scale) cost += 0.6
        if (old.has(n)) cost += 0.7
        if (info.id === 'score' && value === 100 && !n.outOf100) continue
        if (info.id === 'score') cost += n.outOf100 ? -0.6 : 0.3
        cost -= 0.12 * Math.min(3, Math.max(0, (seen.get(n.value.toFixed(2)) ?? 0) - 1))
        best.set(value, Math.min(best.get(value) ?? Infinity, cost))
      }
    }
    options.set(info.id, [...best].map(([value, cost]) => ({ value, cost })).sort((a, b) => a.cost - b.cost).slice(0, 12))
  }

  const values: Reading['values'] = {}
  const sure = new Set<Metric>()
  // نسبة الدهون = كتلة الدهون ÷ الوزن. هذه الحسبة تكشف القراءة الغلط.
  const none: Candidate[] = [{ value: NaN, cost: 0.9 }]
  const pick = (id: Metric) => [...options.get(id)!, ...none]
  let lowest = Infinity
  for (const w of pick('w')) for (const fm of pick('fm')) for (const f of pick('f')) for (const ffm of pick('ffm').slice(0, 6)) {
    const known = [w, fm, f].every((c) => !Number.isNaN(c.value))
    const off = known ? Math.abs(f.value - (100 * fm.value) / w.value) : NaN
    const free = Math.abs(w.value - fm.value - ffm.value)
    let cost = w.cost + fm.cost + f.cost + ffm.cost
    if (known) cost += off < 0.2 ? -1.2 : Math.min(1.5, off / 2)
    if (!Number.isNaN(free)) cost += free < 0.2 ? -0.6 : Math.min(1, free / 4)
    if (fm.value >= w.value || ffm.value >= w.value) cost += 3
    if (cost >= lowest) continue
    lowest = cost
    sure.clear()
    for (const [id, c] of [['w', w], ['fm', fm], ['f', f], ['ffm', ffm]] as const) {
      if (Number.isNaN(c.value)) delete values[id]
      else values[id] = c.value
    }
    if (off < 0.2) for (const id of ['w', 'fm', 'f'] as const) sure.add(id)
    if (free < 0.2) for (const id of ['w', 'fm', 'ffm'] as const) sure.add(id)
  }
  const lean = values.ffm ?? (values.w && values.fm ? values.w - values.fm : undefined)
  for (const { id } of METRICS) {
    if (['w', 'fm', 'f', 'ffm'].includes(id)) continue
    let list = options.get(id)!
    // العضلات الهيكلية نحو نصف الكتلة بدون دهون، والماء نحو ثلاثة أرباعها.
    if (lean && id === 'm') list = list.filter((c) => c.value > 0.42 * lean && c.value < 0.68 * lean)
    if (lean && id === 'water') list = list.filter((c) => c.value > 0.64 * lean && c.value < 0.82 * lean)
    if (lean && id === 'protein') list = list.filter((c) => c.value > 0.14 * lean && c.value < 0.26 * lean)
    if (lean && id === 'mineral') list = list.filter((c) => c.value > 0.04 * lean && c.value < 0.1 * lean)
    if (lean && id === 'bmr') list = [...list].sort((a, b) => Math.abs(a.value - (370 + 21.6 * lean)) - Math.abs(b.value - (370 + 21.6 * lean)))
    if (!list[0]) continue
    values[id] = list[0].value
    if ((seen.get(list[0].value.toFixed(2)) ?? 0) > 1) sure.add(id)
    if (id === 'score' && all.some((n) => n.outOf100 && n.value === values.score)) sure.add(id)
    if (id === 'bmr' && lean && Math.abs(list[0].value - (370 + 21.6 * lean)) < 12) sure.add(id)
  }
  const { water, protein, mineral } = values
  if (lean && water && protein && mineral && Math.abs(water + protein + mineral - lean) < 0.3) {
    for (const id of ['water', 'protein', 'mineral'] as const) sure.add(id)
  }
  return { values, unsure: METRICS.map((m) => m.id).filter((id) => id in values && !sure.has(id)), date: readDate(lines) }
}

/** تاريخ القياس من رأس الورقة، بسنة من أربعة أرقام. */
function readDate(lines: Word[][]) {
  for (const line of lines) {
    const text = latin(line.map((w) => w.text).join(' ')).replace(/\s*([./-])\s*/g, '$1')
    const a = /(20\d\d)[./-](\d{1,2})[./-](\d{1,2})/.exec(text)
    const b = /(\d{1,2})[./-](\d{1,2})[./-](20\d\d)/.exec(text)
    const [y, m, d] = a ? [a[1], a[2], a[3]] : b ? [b[3], b[2], b[1]] : []
    if (!y || !m || !d || Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) continue
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  return null
}

export const found = (r: Reading) => Object.keys(r.values).length
