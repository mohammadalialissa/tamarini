import { readFigures, type Cell, type Parts } from './segments.ts'
import { covers, latin, middle, type Word } from './words.ts'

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

export interface Reading {
  values: Partial<Record<Metric, number>>
  /** أرقام لم تؤكدها قراءة ثانية أو حسبة، فيراجعها المستخدم. */
  unsure: Metric[]
  date: string | null
  /** التحليل المقطعي، وما يحتاج مراجعة منه. */
  parts: Parts
  doubt: Cell[]
  /** الورقة إيصال طويل وليست ورقة InBody. */
  slip?: boolean
}

const PHRASES: [Metric, string][] = [
  ['ffm', 'fat free mass'], ['ffm', 'الكتله الخاليه من الدهون'], ['ffm', 'كتله خاليه من الدهون'],
  ['fm', 'body fat mass'], ['fm', 'كتله الدهون'], ['fm', 'كتله دهون الجسم'], ['fm', 'دهون الجسم كجم'], ['fm', 'كتله الدهون بالجسم'],
  ['f', 'percent body fat'], ['f', 'pbf'], ['f', 'نسبه الدهون'], ['f', 'نسبه دهون الجسم'], ['f', 'النسبه المئويه للدهون'], ['f', 'النسبه المئويه لدهون الجسم'], ['f', 'النسبه المئويه'],
  ['m', 'skeletal muscle mass'], ['m', 'smm'], ['m', 'كتله العضلات الهيكليه'], ['m', 'كتله العضل الهيكلي'], ['m', 'العضلات الهيكليه'], ['m', 'كتله الهيكل العضلي'], ['m', 'كتله الهيكل'],
  ['bmi', 'body mass index'], ['bmi', 'bmi'], ['bmi', 'مؤشر كتله الجسم'], ['bmi', 'مؤشر كتله'],
  ['score', 'inbody score'], ['score', 'fitness score'], ['score', 'نقاط inbody'], ['score', 'نقاط'], ['score', 'درجه inbody'], ['score', 'نتيجه inbody'],
  ['vf', 'visceral fat level'], ['vf', 'مستوي الدهون الحشويه'], ['vf', 'مستوي دهون الاحشاء'], ['vf', 'visceral fat'], ['vf', 'level'], ['vf', 'المستوي'], ['vf', 'الدهون الحشويه'],
  ['bmr', 'basal metabolic rate'], ['bmr', 'basal metabolic'], ['bmr', 'معدل الايض'], ['bmr', 'معدل الايض الاساسي'], ['bmr', 'معدل الاستقلاب الاساسي'], ['bmr', 'الايض الاساسي'],
  ['water', 'total body water'], ['water', 'اجمالي ماء الجسم'], ['water', 'اجمالي الماء'], ['water', 'مجموع ماء الجسم'], ['water', 'ماء الجسم'], ['water', 'اجمالي المياه بالجسم'], ['water', 'اجمالي المياه'],
  ['protein', 'protein'], ['protein', 'البروتين'], ['protein', 'بروتين'],
  ['mineral', 'minerals'], ['mineral', 'المعادن'], ['mineral', 'الاملاح المعدنيه'], ['mineral', 'معادن'],
  ['whr', 'waist hip ratio'], ['whr', 'waisthip ratio'], ['whr', 'whr'], ['whr', 'نسبه الخصر الي الورك'], ['whr', 'نسبه الخصر للورك'], ['whr', 'نسبه الخصر'], ['whr', 'الخصر الي الورك'], ['whr', 'حجم الخصر'],
  ['w', 'weight'], ['w', 'الوزن'], ['w', 'وزن'], ['w', 'وزن الجسم'],
]
/** «الوزن المستهدف» و«التحكم بالوزن» ليست وزنك الحالي. */
const NOT_WEIGHT = ['المطلوب', 'target', 'ideal', 'control', 'loss', 'gain', 'المستهدف', 'المثالي', 'الهدف', 'التحكم', 'ضبط']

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
interface Num {
  value: number
  fraction: boolean
  at: Word
  scale?: boolean
  outOf100?: boolean
  /** القراءتان اتفقتا على نفس الرقم في نفس المكان. */
  twice?: boolean
}

/** الأرقام المفردة فقط. المدى الطبيعي مثل (55.1~74.5) ليس قياسا، ويرجع مكانه في ranges. */
function numbers(words: Word[], ranges: Word[]): Num[] {
  const out: Num[] = []
  // القوس المفتوح يشمل كلمتين بعده بالكثير، لأن قفلته تضيع أحيانا.
  let open = 0
  for (const at of words) {
    // النقطة تُقرأ شرطة أحيانا: 27-4 بدل 27.4.
    const text = latin(at.text).replace(/^(\d{1,3})-(\d)$/, '$1.$2')
    // التاريخ في السجل، والوقت المطبوع تحته، يُقرآن أحيانا في القراءة الثانية كأنهما قياس: 20.4 بدل 26.11.02.
    if (/^\d{2,4}[./-]\d{1,2}[./-]\d{1,4}\D*$/.test(text)) {
      ranges.push(at, { ...at, y0: at.y1, y1: at.y1 + 1.6 * middle(at).h })
      continue
    }
    const inside = open-- > 0 || /^[([{]/.test(text)
    // القوس الملتصق بكلمة، مثل «(%)_النسبة»، ليس بداية مدى. ولا «9(» لأنها وحدة «(kg)» انقرأت غلط.
    if (/[([{][^\p{L}]*$/u.test(text) && !/^\d{1,2}[([{]\D*$/.test(text)) open = 2
    if (/[)\]}]/.test(text)) open = 0
    if (inside || /\d\s*[~\-–—]\s*\d/.test(text) || /[~]/.test(text)) {
      if (/\d/.test(text)) ranges.push(at)
      continue
    }
    if (/^\/\s*100$/.test(text)) continue
    // في الورقة العربية تنعكس: «/10071» هي 71 من 100.
    const score = /^(\d{2,3})\s*[/|l]\s*100/.exec(text) ?? /^\/100(\d{2,3})$/.exec(text)
    const match = score ?? /^[^\d.]{0,3}(\d{1,4}(?:\.\d{1,2})?)(?:kg|l|kcal|%|كجم|points?)?[^\d]{0,2}$/i.exec(text)
    if (match) out.push({ value: Number(match[1]), fraction: match[1].includes('.'), at, outOf100: Boolean(score) })
  }
  return out
}

/** أرقام كل القراءات. الثانية تؤكد الأولى، أو تكمل اللي فاتها. */
function gather(passes: Word[][]) {
  const ranges: Word[] = []
  const lists = passes.map((words) => rows(words).flatMap((line) => markScales(numbers(line, ranges))))
  const all: Num[] = []
  for (const list of lists) for (const n of list) {
    if (ranges.some((r) => r !== n.at && covers(r, n.at))) continue
    const twin = all.find((o) => covers(o.at, n.at))
    if (!twin) all.push(n)
    else if (twin.value === n.value) {
      twin.twice = true
      twin.scale ||= n.scale
    } else if (!twin.fraction && n.fraction && String(n.value).replace('.', '') === String(twin.value)) Object.assign(twin, { value: n.value, fraction: true })
    else if (n.value === round(twin.value * 10)) twin.twice ||= twin.fraction
    else if (!(twin.fraction && !n.fraction)) all.push(n)
  }
  return all
}

/** سجل القياسات السابقة: عدة قيم بفاصلة بعد اسم واحد، والأحدث أبعدها عن الاسم. */
function markHistory(line: Num[], label: Label, rtl: boolean) {
  const side = line.filter((n) => n.fraction && !n.scale && (rtl ? n.at.x1 < label.box.x0 + 4 : n.at.x0 > label.box.x1 - 4))
  if (side.length < 2 || !side.every((n) => Math.abs(n.value / side[0].value - 1) < 0.35)) return new Set<Num>()
  side.sort((a, b) => (rtl ? b.at.x0 - a.at.x0 : a.at.x0 - b.at.x0)).pop()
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
  // التدريج بدون فواصله لا يتصاعد (5.0 تصير 50)، لكن المسافات بين أرقامه تبقى متساوية وكلها من مضاعفات الخمسة.
  for (let i = 0; i < list.length; ) {
    let end = i + 1
    const gap = end < list.length ? middle(list[end].at).x - middle(list[i].at).x : 0
    while (end < list.length && Math.abs((middle(list[end].at).x - middle(list[end - 1].at).x) / gap - 1) < 0.25 && Math.abs(middle(list[end].at).h / middle(list[i].at).h - 1) < 0.35) end++
    const even = list.slice(i, end)
    if (even.length > 4 && even.filter((n) => isRound(n.value)).length > 0.7 * even.length) for (const n of even) if (!n.fraction || !((n.value * 2) % 1)) n.scale = true
    i = Math.max(i + 1, end - 1)
  }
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
          if (id === 'w' && (words[i].text === 'بالوزن' || [words[i - 2]?.text === 'التحكم' ? words[i - 2] : undefined, words[i - 1], words[i + 1]].some((n) => n && NOT_WEIGHT.some((not) => alike(n.text, not))))) continue
          const span = words.slice(i, i + parts.length).map((w) => w.at)
          parts.forEach((_, j) => used.add(i + j))
          found.push({ id, rtl, box: { text: phrase, x0: Math.min(...span.map((s) => s.x0)), x1: Math.max(...span.map((s) => s.x1)), y0: Math.min(...span.map((s) => s.y0)), y1: Math.max(...span.map((s) => s.y1)) } })
        }
      }
    }
  }
  return found
}

interface Candidate {
  value: number
  cost: number
  /** رقم ما له اسم مقروء بجنبه. لا يُقبل إلا إذا أكدته الحسبة. */
  loose: boolean
}

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by + 1e-9
/** أرقام التدريج من مضاعفات الخمسة، والقياس نادر يكون منها. */
const isRound = (value: number) => near(value % 5, 0, 0)

/**
 * يقرأ الورقة من قراءة واحدة أو أكثر لنفس الصورة.
 * الورقة العربية تجي بترتيبين: الرقم يسار الاسم أو يمينه، فنجرب الاثنين ونأخذ الأوضح.
 */
export function readSheet(...passes: Word[][]): Reading {
  const slip = readSlip(passes)
  if (slip) return slip
  const words = passes.flat()
  const lines = passes.map(rows)
  const all = gather(passes)
  // «77/100» تُقرأ أحيانا كلمتين بحجمين مختلفين.
  const hundreds = words.filter((w) => /^[/|l7]?100$/.test(latin(w.text))).map((w) => ({ ...w, slash: w.text.length > 3 }))
  for (const n of all) {
    const h = n.at.y1 - n.at.y0
    if (hundreds.some((t) => !covers(t, n.at) && (t.slash || h > 1.2 * (t.y1 - t.y0)) && t.y0 < n.at.y1 && t.y1 > n.at.y0 && [t.x0 - n.at.x1, n.at.x0 - t.x1].some((gap) => gap > -0.3 * h && gap < 1.5 * h))) n.outOf100 = true
  }
  const names = lines.flatMap(labels)
  const width = Math.max(1, ...words.map((w) => w.x1)) - Math.min(...words.map((w) => w.x0), 0)
  const sides = names.some((l) => l.rtl) ? [false, true] : [false]
  const tries = sides.map((rtl) => solve(all, names, width, readHeight(lines), rtl))
  const best = tries.reduce((a, b) => (b.weight > a.weight ? b : a))
  return { ...readFigures(passes, best.values), values: best.values, unsure: METRICS.map((m) => m.id).filter((id) => id in best.values && !best.sure.has(id)), date: lines.map(readDate).find(Boolean) ?? null }
}

type Unit = 'cm' | 'kg' | '%' | 'kcal' | ''
/** exact: كم قراءة شافت الرقم نفسه كاملا، بخانته بعد الفاصلة. */
interface Token { value: number; unit: Unit; fraction: boolean; votes: number; exact: number }
/** مكان رقم واحد على الورق، وكل ما قالته القراءات عنه. */
interface Spot { at: Word; options: Token[] }
type Field = Metric | 'height' | 'share'

/** أسطر الإيصال بترتيب طباعتها. الترتيب والوحدة يعرّفان الرقم حتى لو ما انقرأ اسمه. */
const SLIP: { id: Field; unit: Unit; min: number; max: number; names: string[] }[] = [
  { id: 'height', unit: 'cm', min: 120, max: 230, names: ['الطول'] },
  { id: 'w', unit: 'kg', min: 25, max: 300, names: ['الوزن'] },
  { id: 'bmi', unit: '', min: 10, max: 70, names: ['معدل', 'السمنه'] },
  { id: 'score', unit: '', min: 20, max: 100, names: ['النتيجه', 'الصحيه'] },
  { id: 'w', unit: 'kg', min: 25, max: 300, names: ['الوزن'] },
  { id: 'm', unit: 'kg', min: 8, max: 90, names: ['الهيكل', 'العظمي', 'العضلات', 'والعضلات'] },
  { id: 'fm', unit: 'kg', min: 1, max: 180, names: ['وزن', 'الدهون'] },
  { id: 'share', unit: '%', min: 20, max: 80, names: ['نسبه', 'المياه'] },
  { id: 'protein', unit: 'kg', min: 2, max: 40, names: ['بروتين'] },
  { id: 'bmi', unit: '', min: 10, max: 70, names: ['معدل', 'السمنه'] },
  { id: 'f', unit: '%', min: 2, max: 75, names: ['نسبه', 'الدهون'] },
  { id: 'vf', unit: '', min: 1, max: 40, names: ['المخزنه'] },
  { id: 'bmr', unit: 'kcal', min: 600, max: 4500, names: ['حرق'] },
]

/** الرقم ملتصق باسمه في الإيصال: «81.3kg:الوزن». الوقت 20:15 يبقى كما هو. */
const splitColons = (words: Word[]) =>
  words.flatMap((at) => {
    const parts = /\d:\d/.test(at.text) ? [at.text] : at.text.split(':')
    return parts.filter(Boolean).map((text) => ({ ...at, text }))
  })

function tokens(line: Word[]): { at: Word; token: Token }[] {
  const out: { at: Word; token: Token }[] = []
  for (let i = 0; i < line.length; i++) {
    const at = line[i]
    let text = latin(at.text)
    // «34 .1kg» رقم واحد انفصل نصفه.
    if (/^\d+$/.test(text) && /^\.\d/.test(line[i + 1]?.text ?? '')) text += latin(line[++i].text)
    if (/\d[~\-–—]\d/.test(text) || /^[([{]/.test(text)) continue
    const match = /^[^\d.\-]{0,2}(\d{1,4}(?:\.\d)?)\d?%?(kcal|kg|cm|%)?/i.exec(text)
    if (!match) continue
    // الإيصال يطبع خانة واحدة بعد الفاصلة، فالثانية بداية «kg» انقرأت رقما: 14.66 بدل 14.6kg.
    const unit = (match[2]?.toLowerCase() ?? (text[match[0].length - 1] === '%' ? '%' : '')) as Unit
    out.push({ at, token: { value: Number(match[1]), unit, fraction: match[1].includes('.'), votes: 1, exact: 1 } })
  }
  return out
}

function spots(lists: ReturnType<typeof tokens>[]) {
  const out: Spot[] = []
  for (const list of lists) for (const { at, token } of list) {
    const spot = out.find((s) => covers(s.at, at))
    const same = spot?.options.find((o) => o.value === token.value)
    if (!spot) out.push({ at, options: [{ ...token }] })
    else if (!same) spot.options.push({ ...token })
    else {
      same.votes++
      same.exact++
      same.unit ||= token.unit
      same.fraction ||= token.fraction
    }
  }
  // «34» و«34.1» في نفس المكان رقم واحد ضاعت خانته الأخيرة في قراءة منها.
  for (const spot of out) for (const whole of spot.options.filter((o) => !o.fraction)) {
    const full = spot.options.filter((o) => o.fraction && Math.floor(o.value) === whole.value)
    if (full.length !== 1) continue
    full[0].votes += whole.votes
    full[0].unit ||= whole.unit
    spot.options.splice(spot.options.indexOf(whole), 1)
  }
  return out.sort((a, b) => middle(a.at).y - middle(b.at).y)
}

/** عرض الإيصال بالبكسل اللي ينقرأ عنده خطه. */
export const SLIP_WIDTH = 1000
export const isSlip = (short: number, long: number, by = 2.2) => long > by * short

/** إيصال موازين تحليل الجسم الطويل. يرجع null إذا لم تكن الورقة منه. */
function readSlip(passes: Word[][]): Reading | null {
  const split = passes.map(splitColons)
  const all = split.flat()
  if (all.length < 20) return null
  // كلام الإيصال عمود ضيق، حتى لو كانت الصورة نفسها عريضة.
  const extent = (from: (w: Word) => number, to: (w: Word) => number) => {
    const [low, high] = [all.map(from).sort((a, b) => a - b), all.map(to).sort((a, b) => a - b)]
    return high[Math.floor(0.95 * high.length)] - low[Math.floor(0.05 * low.length)]
  }
  if (!isSlip(extent((w) => w.x0, (w) => w.x1), extent((w) => w.y0, (w) => w.y1), 1.8)) return null
  const lines = split.map(rows)
  const list = spots(lines.map((l) => l.flatMap(tokens)))
  const having = (unit: Unit) => list.flatMap((s) => s.options.filter((o) => o.unit === unit))
  if (having('kg').length < 3) return null
  const texts = all.map((w) => ({ text: clean(w.text), ...middle(w) })).filter((w) => isArabic(w.text))
  const labelled = list.map(({ at }) => {
    const { y, h } = middle(at)
    const beside = texts.filter((w) => Math.abs(w.y - y) < 0.6 * h)
    return SLIP.map((f) => Math.min(2, f.names.filter((name) => beside.some((w) => alike(w.text, name))).length))
  })
  const height = having('cm').filter((t) => t.value >= 120 && t.value <= 230).sort((a, b) => b.votes - a.votes)[0]?.value

  const mass = (min: number, max: number) => [...new Set(list.flatMap((s) => s.options.filter((o) => o.fraction && (o.unit === 'kg' || !o.unit) && o.value >= min && o.value <= max).map((o) => o.value)))]
  let best: { score: number; picked: Map<Field, Token>; w: number; fat: number; proof: number } | undefined
  for (const w of mass(25, 300)) for (const fm of mass(1, 0.7 * w)) {
    const [fat, index, lean] = [(100 * fm) / w, height ? w / (height / 100) ** 2 : NaN, w - fm]
    const worth = (t: Token, f: (typeof SLIP)[number], label: number) => {
      if (t.value < f.min || t.value > f.max || (t.unit && t.unit !== f.unit)) return -1
      if (f.id === 'w' && t.value !== w) return -1
      if (f.id === 'fm' && t.value !== fm) return -1
      // «23.6%» تُقرأ أحيانا 23 فقط، وهذا يكفي لتأكيد الحسبة.
      if (f.id === 'f') return near(t.value, fat, 0.16) ? 6 : !t.fraction && label > 1 && t.value === Math.floor(fat) ? 3 : -1
      if (f.id === 'bmi') return !t.fraction || (height && !near(t.value, index, 0.16)) ? -1 : height ? 5 : 1
      if (f.id === 'm' && (t.value < 0.4 * lean || t.value > 0.68 * lean)) return -1
      if (f.id === 'protein' && (t.value < 0.14 * lean || t.value > 0.3 * lean)) return -1
      // الماء بين 62% و78% من الكتلة بدون دهون، وغير كذا رقم انقرا غلط.
      if (f.id === 'share' && (t.value * w < 62 * lean || t.value * w > 78 * lean)) return -1
      // حرق الجسم قريب من 370 + 21.6 × الكتلة بدون دهون.
      if (f.id === 'bmr' && Math.abs(t.value / (370 + 21.6 * lean) - 1) > 0.2) return -1
      // النقاط ومستوى الدهون بدون وحدة، فلا بد من اسم أو فاصلة.
      if (f.id === 'score') return label && !t.fraction ? 2 : -1
      if (f.id === 'vf') return t.fraction ? 2 + label : label ? 0.5 : -1
      return (t.unit ? 3 : t.fraction || label ? 0.5 : -1) + label
    }
    const choice = (i: number, j: number) => {
      let top: { value: number; token: Token } | undefined
      for (const token of list[i].options) {
        const value = worth(token, SLIP[j], labelled[i][j])
        if (value > 0 && (!top || value + token.votes > top.value)) top = { value: value + token.votes, token }
      }
      return top
    }
    // أفضل مطابقة تحافظ على الترتيب بين الأرقام وأسطر الإيصال.
    const table = Array.from({ length: list.length + 1 }, () => new Array<number>(SLIP.length + 1).fill(0))
    for (let i = list.length - 1; i >= 0; i--) for (let j = SLIP.length - 1; j >= 0; j--) {
      const here = choice(i, j)
      table[i][j] = Math.max(table[i + 1][j], table[i][j + 1], here ? here.value + table[i + 1][j + 1] : 0)
    }
    if (best && table[0][0] <= best.score) continue
    const picked = new Map<Field, Token>()
    let [weights, proof] = [0, 0]
    for (let i = 0, j = 0; i < list.length && j < SLIP.length; ) {
      if (table[i][j] === table[i + 1][j]) i++
      else if (table[i][j] === table[i][j + 1]) j++
      else {
        const { id } = SLIP[j]
        if (id === 'w') weights++
        if (id === 'f' || (id === 'bmi' && height)) proof++
        picked.set(id, choice(i, j)!.token)
        i++
        j++
      }
    }
    // وزن أو دهون ليست في سطرها من الإيصال رقم من مكان ثان.
    if (!picked.has('w') || !picked.has('fm')) continue
    if (weights > 1) proof++
    best = { score: table[0][0], picked, w, fat, proof }
  }
  if (!best || best.proof < 2 || best.picked.size < 6) return null

  const { picked, w } = best
  const values: Reading['values'] = {}
  const unsure: Metric[] = []
  const set = (id: Metric, value: number, sure: boolean) => {
    values[id] = value
    if (!sure) unsure.push(id)
  }
  // ما لا تؤكده حسبة يحتاج قراءتين تتفقان عليه، وبخانته بعد الفاصلة إذا الإيصال يطبعها.
  const agreed = (id: Field) => picked.get(id)!.votes > 1 && (picked.get(id)!.fraction || id === 'score' || id === 'bmr')
  const [fm, f] = [picked.get('fm')!, picked.get('f')]
  set('w', w, true)
  set('fm', fm.value, Boolean(f) || fm.votes > 1)
  set('f', f?.fraction ? f.value : round(best.fat), Boolean(f) || fm.votes > 1)
  set('ffm', round(w - fm.value), Boolean(f) || fm.votes > 1)
  if (picked.has('bmi')) set('bmi', picked.get('bmi')!.value, Boolean(height))
  for (const id of ['m', 'protein', 'vf', 'bmr', 'score'] as const) if (picked.has(id)) set(id, picked.get(id)!.value, agreed(id))
  // الإيصال يطبع الماء نسبة من الوزن، والتطبيق يحفظه باللتر.
  if (picked.has('share')) set('water', round((w * picked.get('share')!.value) / 100), agreed('share'))
  return { values, ...slipParts(list, w - fm.value), unsure: METRICS.map((m) => m.id).filter((id) => unsure.includes(id)), date: lines.map(readDate).find(Boolean) ?? null, slip: true }
}

/**
 * آخر الإيصال: خمسة أسطر لعضل الأجزاء بالكيلو، وبعدها بسطرين خمسة لنسبة دهونها، بنفس الترتيب.
 * الجذع أثقلها بفرق، فمنه نعرف ترتيب البقية حتى لو فات سطر.
 */
function slipParts(list: Spot[], lean: number): Pick<Reading, 'parts' | 'doubt'> {
  const parts: Parts = {}
  const doubt: Cell[] = []
  const column = list.flatMap((s) => s.options.filter((o) => o.fraction).map((o) => ({ ...o, ...middle(s.at) }))).sort((a, b) => b.votes - a.votes)
  const order = ['ra', 'la', 't', 'rl', 'll'] as const
  const tries = column.filter((t) => t.unit === 'kg' && t.value > 0.36 * lean && t.value < 0.6 * lean).flatMap((trunk) => {
    const limbs = column.filter((o) => o.unit === 'kg' && o.value < 0.6 * trunk.value && Math.abs(o.x - trunk.x) < 3 * trunk.h)
    const gaps = limbs.map((o) => Math.abs(o.y - trunk.y)).filter((d) => d > 0.8 * trunk.h).sort((a, b) => a - b)
    if (!gaps.length || gaps[0] > 6 * trunk.h) return []
    const row = (k: number, step: number, from: typeof column) => from.find((o) => Math.abs((o.y - trunk.y) / step - k) < 0.35)
    const [top, bottom] = [row(-2, gaps[0], limbs), row(2, gaps[0], limbs)]
    const step = top && bottom ? (bottom.y - top.y) / 4 : gaps[0]
    const kilos = order.map((_, i) => (i === 2 ? trunk : row(i - 2, step, limbs)))
    const shares = column.filter((o) => (!o.unit || o.unit === '%') && o.value < 80 && Math.abs(o.x - trunk.x) < 4 * trunk.h)
    const total = kilos.reduce((n, o) => n + (o?.value ?? 0), 0)
    return kilos.filter(Boolean).length > 3 && total > 0.7 * lean && total < 1.02 * lean ? [{ m: kilos, fp: order.map((_, i) => row(i + 5, step, shares)) }] : []
  })
  if (tries.length) for (const layer of ['m', 'fp'] as const) for (const [i, id] of order.entries()) {
    const read = tries[0][layer][i]
    if (!read) continue
    parts[`${layer}-${id}`] = read.value
    // قراءة ضاعت خانتها بعد الفاصلة تؤكد الكيلو وحده، لا الخانة.
    if (read.exact < 2) doubt.push(`${layer}-${id}`)
  }
  return { parts, doubt }
}

function solve(read: Num[], names: Label[], width: number, height: number | null, rtl: boolean) {
  // القارئ الإنقليزي يطلع أرقاما من داخل الكلمات العربية نفسها.
  const all = read.filter((n) => !names.some(({ box }) => n.at.x0 >= box.x0 && n.at.x1 <= box.x1 && Math.abs(middle(n.at).y - middle(box).y) < 0.5 * middle(box).h && n.at.x1 - n.at.x0 < 0.4 * (box.x1 - box.x0)))
  const count = new Map<number, number>()
  for (const n of all) if (!n.scale) count.set(n.value, (count.get(n.value) ?? 0) + 1)
  const repeats = (value: number) => Math.min(3, Math.max(0, (count.get(value) ?? 0) - 1))
  const past = new Set<Num>()
  const exact = new Set(all.filter((n) => n.fraction).map((n) => n.value))

  const options = new Map<Metric, Candidate[]>()
  for (const info of METRICS) {
    const best = new Map<number, number>()
    for (const label of names.filter((l) => l.id === info.id)) {
      const from = middle(label.box)
      const h = Math.max(from.h, 1)
      const old = markHistory(all.filter((n) => Math.abs(middle(n.at).y - from.y) < 0.8 * h), label, rtl)
      for (const n of old) past.add(n)
      for (const n of all) {
        const at = middle(n.at)
        const touching = Math.max(n.at.x0 - label.box.x1, label.box.x0 - n.at.x1) < 2.5 * h && Math.abs(at.y - from.y) < h
        // نقاط الورقة ومستوى الدهون والسعرات ليس لها تدريج، فرقم التدريج هنا غلط أكيد.
        if (n.scale && !info.digits && !(info.id === 'vf' && touching)) continue
        let { value } = n
        let cost = 0
        // الفاصلة تضيع أحيانا: 721 بدل 72.1.
        if (value > info.max && info.digits && !n.fraction) {
          // طرف العمود في الرسم يُقرأ «1» قبل الرقم: 1332 بدل 33.2.
          const bar = info.digits === 1 && value > 1000 && value < 2000
          value = (bar ? value - 1000 : value) / 10 ** info.digits
          cost += bar ? 0.4 : 0.35
        }
        if (value < info.min || value > info.max) continue
        const dy = at.y - from.y
        let dx = rtl ? label.box.x0 - n.at.x1 : n.at.x0 - label.box.x1
        // «المستوى 7»: الرقم ملاصق للكلمة، ومكانه يتغير حسب اتجاه السطر.
        if (info.id === 'vf' && dx < -h) dx = rtl ? n.at.x0 - label.box.x1 : label.box.x0 - n.at.x1
        if (info.id === 'vf' && dx > 4 * h && Math.abs(dy) < 1.4 * h) continue
        if (Math.abs(dy) < 1.4 * h && dx > -h) cost += 0.9 * (dx / width) + 0.12 * (Math.abs(dy) / h)
        else if (dy > 0 && dy < 6 * h && n.at.x1 > label.box.x0 - 2 * h && n.at.x0 < label.box.x1 + 4 * h) cost += 0.25 + 0.06 * (dy / h)
        else continue
        // تدريج الرسم أعداد صحيحة، والقياس فيه فاصلة.
        if (info.digits && !n.fraction) cost += value === n.value ? 0.8 : 0.45
        if (!info.digits && n.fraction) cost += 0.8
        if (info.digits === 1 && isRound(value)) cost += 0.4
        // المعادن مطبوعة برقمين بعد الفاصلة، فالناقص منها قراءة مبتورة.
        if (info.id === 'mineral' && value === round(value)) cost += 0.5
        // 0.80 و0.90 أرقام المؤشر، ولا يتميز القياس عنها.
        if (info.id === 'whr' && Math.abs(value * 20 - Math.round(value * 20)) < 1e-6) continue
        if (n.scale && !touching) cost += 0.6
        // أرقام المؤشر تحت القياس أصغر منه.
        if (['vf', 'whr'].includes(info.id) && at.h < 0.8 * h) cost += 0.4
        if (old.has(n)) cost += 0.7
        if (info.id === 'score' && !n.outOf100 && (value === 100 || at.h < 1.1 * h)) continue
        if (info.id === 'score') cost += n.outOf100 ? -0.6 : 0.3
        cost -= 0.12 * repeats(value)
        best.set(value, Math.min(best.get(value) ?? Infinity, cost))
      }
    }
    options.set(info.id, [...best].map(([value, cost]) => ({ value, cost, loose: false })).sort((a, b) => a.cost - b.cost).slice(0, 14))
  }
  // كل رقم بفاصلة قد يكون القياس، حتى لو اسمه ما انقرأ.
  const pool = new Map<number, number>()
  for (const n of all) if (n.fraction && !n.scale) {
    const cost = 1.1 + (isRound(n.value) ? 0.4 : 0) + (past.has(n) ? 0.3 : 0) - 0.12 * repeats(n.value)
    pool.set(n.value, Math.min(pool.get(n.value) ?? Infinity, cost))
  }
  const pick = (id: Metric): Candidate[] => {
    const { min, max } = metric(id)
    const named = options.get(id)!
    return [...named, ...[...pool].filter(([v]) => v >= min && v <= max && !named.some((c) => c.value === v)).map(([value, cost]) => ({ value, cost, loose: true }))]
  }

  // الورقة تعيد نفس القياس بأكثر من شكل: نسبة الدهون، والكتلة بدون دهون، والحرق (370 + 21.6 × الكتلة بدون دهون).
  // نختار الوزن وكتلة الدهون اللي تتفق معهم أكثر الأرقام.
  const none: Candidate = { value: NaN, cost: 0.9, loose: false }
  const [fs, ffms, bmis] = [pick('f'), pick('ffm'), pick('bmi')]
  const burns = [...new Set(all.filter((n) => !n.fraction && !n.scale && n.value >= 600 && n.value <= 4500).map((n) => n.value))]
  const match = (list: Candidate[], wanted: number, by: number, slack: number) => {
    let [best, hit] = [none, false]
    for (const c of list) {
      const agrees = near(c.value, wanted, by)
      if (c.loose && !agrees) continue
      // الورقة تطبعها كلها بفاصلة، فتطابق أعداد صحيحة صدفة.
      const clear = exact.has(c.value) || c.value % 1 !== 0
      const cost = c.cost + (Number.isNaN(wanted) ? 0 : agrees ? 6 * Math.abs(c.value - wanted) - (clear ? 1.4 : 0) : Math.min(1.5, 0.3 + Math.abs(c.value - wanted) / slack))
      if (cost < best.cost) [best, hit] = [{ ...c, cost }, agrees && clear]
    }
    return { ...best, hit }
  }
  // الماء والبروتين والمعادن مجموعها الكتلة بدون دهون.
  const printed = (id: Metric) => options.get(id)!.filter((c) => exact.has(c.value)).slice(0, 5).map((c) => c.value)
  const sums = printed('water').flatMap((a) => printed('protein').flatMap((b) => printed('mineral').map((c) => ({ a, b, c, total: a + b + c }))))
    .filter(({ a, b, c, total }) => a > 0.64 * total && a < 0.82 * total && b > 0.14 * total && b < 0.26 * total && c > 0.04 * total && c < 0.1 * total)
  type Matched = ReturnType<typeof match>
  let top: { w: Candidate; fm: Candidate; f: Matched; ffm: Matched; bmi: Matched; bmr: number | undefined; adds: boolean; proof: number } | undefined
  let lowest = Infinity
  for (const w of [...pick('w'), none]) for (const fm of [...pick('fm'), none]) {
    if (fm.value >= 0.75 * w.value) continue
    const lean = w.value - fm.value
    const f = match(fs, (100 * fm.value) / w.value, 0.16, 2)
    // بدون كتلة الدهون، النسبة والكتلة بدون دهون تكشفان بعض.
    const ffm = match(ffms, Number.isNaN(lean) ? w.value * (1 - f.value / 100) : lean, Number.isNaN(lean) ? 0.16 : 0.11, 4)
    const bmi = height ? match(bmis, w.value / height ** 2, 0.16, 2) : { ...none, hit: false }
    const mass = Number.isNaN(lean) ? ffm.value : lean
    const bmr = burns.find((v) => near(v, 370 + 21.6 * mass, 3))
    const adds = exact.has(fm.value) && sums.some((s) => near(s.total, lean, 0.16))
    const proof = Number(f.hit) + Number(ffm.hit) + Number(bmi.hit) + (bmr ? 2 : 0) + (adds ? 2 : 0)
    if ((w.loose || fm.loose) && proof < 3) continue
    if (ffm.value >= w.value) continue
    const cost = w.cost + fm.cost + f.cost + ffm.cost + bmi.cost - (bmr ? 1.2 : 0) - (adds ? 1.2 : 0)
    if (cost >= lowest) continue
    lowest = cost
    top = { w, fm, f, ffm, bmi, bmr, adds, proof }
  }

  const values: Reading['values'] = {}
  const sure = new Set<Metric>()
  const set = (id: Metric, value: number | undefined, certain = false) => {
    if (value === undefined || Number.isNaN(value)) return
    values[id] = value
    if (certain) sure.add(id)
  }
  if (top) {
    const { w, fm, f, ffm, bmi, bmr, adds, proof } = top
    // قياس الشهر الماضي في السجل يتفق مع نفسه أيضا، فلا يكفي وحده.
    const old = [...past].some((n) => n.value === w.value) && ![...all].some((n) => n.value === w.value && !past.has(n))
    const solid = !old && (proof > 1 || (f.hit && !f.loose))
    set('w', w.value, solid)
    set('fm', fm.value, solid && (f.hit || ffm.hit || adds))
    set('f', f.value, solid && f.hit && exact.has(f.value))
    set('ffm', ffm.value, solid && ffm.hit && exact.has(ffm.value))
    // الطول مطبوع في الورقة، فالحسبة أصدق من رقم ما يطابقها.
    if (bmi.hit && !bmi.loose) set('bmi', bmi.value, solid && !isRound(bmi.value))
    set('bmr', bmr, true)
  }
  // الناقص منها ينحسب من الباقي، ويراجعه المستخدم.
  if (values.w && !values.fm) set('fm', values.ffm ? round(values.w - values.ffm) : values.f ? round((values.w * values.f) / 100) : undefined)
  if (values.w && values.fm && !values.f) set('f', round((100 * values.fm) / values.w))
  // ما ينحسب من أرقام مؤكدة مؤكد، إلا إذا قرأنا له رقما ثانيا.
  if (values.w && values.fm && !values.ffm) set('ffm', round(values.w - values.fm), sure.has('w') && sure.has('fm') && !options.get('ffm')!.length)
  if (values.w && height && !values.bmi) set('bmi', round(values.w / height ** 2), sure.has('w') && !options.get('bmi')!.length)

  const lean = values.ffm
  const part = (id: Metric, low: number, high: number) => pick(id).filter((c) => !lean || (c.value > low * lean && c.value < high * lean)).sort((a, b) => a.cost - b.cost)
  // رقم أخذته نسبة الدهون أو كتلتها ليس العضلات، إلا إذا ما فيه غيره.
  const taken = (c: Candidate) => c.value === values.f || c.value === values.fm
  // العضلات الهيكلية نحو نصف الكتلة بدون دهون، وتتكرر في الرسم والسجل.
  const share = (c: Candidate) => c.cost + (lean ? 4 * Math.max(0, Math.abs(c.value / lean - 0.56) - 0.04) : 0) + (taken(c) ? 9 : 0)
  const muscle = part('m', 0.42, 0.66).sort((a, b) => share(a) - share(b)).find((c) => !c.loose || (lean && c.value > 0.5 * lean && c.value < 0.62 * lean && repeats(c.value) && !isRound(c.value)))
  set('m', muscle?.value, Boolean(muscle && !muscle.loose && !taken(muscle) && (repeats(muscle.value) || all.some((n) => n.twice && n.value === muscle.value)) && !isRound(muscle.value)))
  const parts = [part('water', 0.64, 0.82), part('protein', 0.14, 0.26), part('mineral', 0.04, 0.1)]
  let sum: number[] | undefined
  lowest = Infinity
  if (lean) for (const a of parts[0]) for (const b of parts[1]) for (const c of parts[2]) {
    const cost = a.cost + b.cost + c.cost + 8 * Math.abs(a.value + b.value + c.value - lean)
    if ([a, b, c].every((x) => exact.has(x.value)) && near(a.value + b.value + c.value, lean, 0.16) && cost < lowest) [lowest, sum] = [cost, [a.value, b.value, c.value]]
  }
  for (const [i, id] of (['water', 'protein', 'mineral'] as const).entries()) set(id, sum?.[i] ?? parts[i].find((c) => !c.loose)?.value, Boolean(sum && lowest < 1.5))

  if (!values.bmr) set('bmr', options.get('bmr')!.find((c) => !lean || Math.abs(c.value / (370 + 21.6 * lean) - 1) < 0.12)?.value)
  if (!values.bmi) set('bmi', options.get('bmi')![0]?.value)
  const points = [...new Set(all.filter((n) => n.outOf100 && !n.scale && n.value >= 20 && n.value <= 130).map((n) => n.value))]
  // النقاط مطبوعة بأكبر خط في الورقة.
  const sizes = all.map((n) => middle(n.at).h).sort((a, b) => a - b)
  const huge = all.filter((n) => !n.fraction && !n.scale && n.value >= 40 && n.value <= 110 && n.value !== 100 && middle(n.at).h > 1.7 * sizes[sizes.length >> 1])
  const big = new Set(huge.map((n) => n.value)).size === 1 ? huge[0].value : undefined
  set('score', points.length === 1 ? points[0] : (big ?? options.get('score')!.find((c) => !isRound(c.value) && c.cost < 0.7)?.value), points.length === 1 && (big === undefined || big === points[0]))
  const [level, other] = options.get('vf')!
  set('vf', level?.value, all.some((n) => n.twice && n.value === level?.value) && !(other && other.cost - level.cost < 0.3))
  // قياس الخصر أبعد من بقية القياسات عن اسمه في بعض الأوراق، لكنه الوحيد هناك بهذا المدى غير رقمي المؤشر 0.80 و0.90.
  const waist = names.filter((l) => l.id === 'whr').flatMap((l) => all.filter((n) => n.value > 0.6 && n.value < 1.3 && (n.value * 20) % 1 > 1e-6 && Math.abs(middle(n.at).y - middle(l.box).y) < 6 * middle(l.box).h && Math.abs(middle(n.at).x - middle(l.box).x) < 0.35 * width))
  set('whr', options.get('whr')![0]?.value ?? (new Set(waist.map((n) => n.value)).size === 1 ? waist[0].value : undefined))

  const known = Object.keys(values) as Metric[]
  return { values, sure, weight: known.length + 2 * sure.size + (top?.proof ?? 0) }
}

/** الطول بالمتر من رأس الورقة، لحساب مؤشر الكتلة. */
function readHeight(passes: Word[][][]) {
  for (const line of passes.flat()) for (const [i, word] of line.entries()) {
    const match = /^(1[2-9]\d|2[0-2]\d)(\.\d)?(cm|سم)?$/i.exec(latin(word.text))
    if (match && (match[3] || /^(cm|سم)$/i.test(line[i + 1]?.text ?? ''))) return Number(match[1] + (match[2] ?? '')) / 100
  }
  return null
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
