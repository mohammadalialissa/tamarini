import { METRICS, type Metric } from './inbody.ts'
import type { WeekType } from './plan.ts'

export interface Entry {
  /** وقت التسجيل بالميلي ثانية، وهو أيضا معرّف الجولة. */
  t: number
  /** يوم التمرين بالتاريخ المحلي، مثل 2026-12-30. */
  d: string
  /** الوزن بالكيلو. صفر يعني وزن الجسم. */
  w: number
  r: number
}

/** قياس إن بدي: ما قُرئ أو كُتب من أرقام الورقة. */
export interface Body {
  d: string
  v: Partial<Record<Metric, number>>
}

export interface State {
  v: 1
  /** نوع أسبوع معروف، ومنه تُحسب بقية الأسابيع بالتناوب. */
  week: { start: string; type: WeekType } | null
  /** الأداة المختارة في الأسبوع الحر لكل تمرين. */
  tools: Record<string, string>
  log: Record<string, Entry[]>
  /** قياس واحد لكل تاريخ، من الأقدم للأحدث. */
  body: Body[]
}

export const KEY = 'tamarini'
export const MAX_WEIGHT = 1000
export const MAX_REPS = 999
const DAY = 86_400_000

export const empty = (): State => ({ v: 1, week: null, tools: {}, log: {}, body: [] })

const two = (n: number) => String(n).padStart(2, '0')
export const dateKey = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`

/** اليوم يبدأ الساعة 4 الفجر، حتى لا ينقسم تمرين آخر الليل على يومين. */
export const trainingDay = (now = new Date()) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < 4 ? 1 : 0), 12)

export const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

/** الأحد الذي يبدأ به أسبوع هذا التاريخ. */
export const weekStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay(), 12)

const dayNumber = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY

export function weekType(state: State, date: Date): WeekType {
  if (!state.week) return 'machine'
  const weeks = Math.round((dayNumber(weekStart(date)) - dayNumber(fromKey(state.week.start))) / 7)
  if (weeks % 2 === 0) return state.week.type
  return state.week.type === 'machine' ? 'free' : 'machine'
}

/** يقرأ الأرقام العربية والإنجليزية والفاصلة العشرية بأي شكل. */
export function parseNumber(text: string): number | null {
  const plain = text
    .trim()
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[٫,،]/g, '.')
  return /^\d+(\.\d*)?$|^\.\d+$/.test(plain) ? Number(plain) : null
}

export const parseWeight = (text: string) => {
  if (!text.trim()) return 0
  const n = parseNumber(text)
  return n === null || n > MAX_WEIGHT ? null : Math.round(n * 100) / 100
}

export const parseReps = (text: string) => {
  const n = parseNumber(text)
  return n === null || !Number.isInteger(n) || n < 1 || n > MAX_REPS ? null : n
}

export const entries = (state: State, move: string) => state.log[move] ?? []

export interface Session {
  d: string
  sets: Entry[]
}

/** الأحدث أولا، والجولات داخل اليوم بترتيب لعبها. */
export function sessions(state: State, move: string): Session[] {
  const days = new Map<string, Entry[]>()
  for (const entry of [...entries(state, move)].sort((a, b) => a.t - b.t)) {
    const sets = days.get(entry.d)
    if (sets) sets.push(entry)
    else days.set(entry.d, [entry])
  }
  return [...days].map(([d, sets]) => ({ d, sets })).sort((a, b) => (a.d < b.d ? 1 : -1))
}

/** أثقل جولة، وعند التساوي الأكثر تكرارا. */
export const best = (sets: Entry[]) => sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a))

export function add(state: State, move: string, w: number, r: number, now = new Date()): State {
  const taken = new Set(entries(state, move).map((e) => e.t))
  let t = now.getTime()
  while (taken.has(t)) t++
  const entry = { t, d: dateKey(trainingDay(now)), w, r }
  return { ...state, log: { ...state.log, [move]: [...entries(state, move), entry] } }
}

export const update = (state: State, move: string, t: number, w: number, r: number): State => ({
  ...state,
  log: { ...state.log, [move]: entries(state, move).map((e) => (e.t === t ? { ...e, w, r } : e)) },
})

export const remove = (state: State, move: string, t: number): State => ({
  ...state,
  log: { ...state.log, [move]: entries(state, move).filter((e) => e.t !== t) },
})

const byDate = (a: Body, b: Body) => (a.d < b.d ? -1 : 1)

export const measure = (state: State, body: Body): State => ({
  ...state,
  body: [...state.body.filter((b) => b.d !== body.d), body].sort(byDate),
})

export const unmeasure = (state: State, d: string): State => ({ ...state, body: state.body.filter((b) => b.d !== d) })

/** أول عشرة أيام من الشهر، إلى أن يُسجل قياسه. */
export const measureDue = (state: State, now: Date) =>
  now.getDate() <= 10 && !state.body.some((b) => b.d.slice(0, 7) === dateKey(now).slice(0, 7))

const change = (from: number, to: number) => ({ by: Math.round((to - from) * 100) / 100, percent: Math.round(((to - from) / from) * 1000) / 10 })
export type Change = ReturnType<typeof change>

export const series = (state: State, id: Metric) => state.body.flatMap((b) => (b.v[id] === undefined ? [] : [{ d: b.d, value: b.v[id] }]))

/** آخر قيمة لمقياس، والفرق عن التي قبلها وعن أول قياس. */
export function latest(state: State, id: Metric) {
  const all = series(state, id)
  const last = all.at(-1)
  if (!last) return null
  const before = all.at(-2)
  return { ...last, sinceLast: before ? change(before.value, last.value) : null, sinceFirst: before ? change(all[0].value, last.value) : null, first: all[0].d }
}

/** أول وأحدث أفضل وزن لتمرين لُعب في يومين أو أكثر. */
export function growth(state: State, move: string) {
  const all = sessions(state, move)
  if (all.length < 2) return null
  const [first, last] = [best(all.at(-1)!.sets), best(all[0].sets)]
  return { from: first, to: last, ...change(first.w || 1, last.w || 1) }
}

export const volume = (sets: Entry[]) => Math.round(sets.reduce((n, e) => n + e.w * e.r, 0))

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isEntry = (x: unknown): x is Entry =>
  isObject(x) &&
  Number.isSafeInteger(x.t) &&
  typeof x.d === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(x.d) &&
  typeof x.w === 'number' &&
  x.w >= 0 &&
  x.w <= MAX_WEIGHT &&
  Number.isInteger(x.r) &&
  (x.r as number) >= 1 &&
  (x.r as number) <= MAX_REPS

const isBody = (x: unknown): x is Body =>
  isObject(x) &&
  typeof x.d === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(x.d) &&
  isObject(x.v) &&
  Object.entries(x.v).every(([id, n]) => METRICS.some((m) => m.id === id && typeof n === 'number' && n >= m.min && n <= m.max))

/** يرمي خطأ إذا لم يكن النص سجلا من هذا التطبيق. */
export function parse(text: string): State {
  const data: unknown = JSON.parse(text)
  if (!isObject(data) || data.v !== 1 || !isObject(data.log)) throw new Error('Not a log')
  const state = empty()
  for (const [move, list] of Object.entries(data.log)) {
    if (!Array.isArray(list) || !list.every(isEntry)) throw new Error('Damaged log')
    state.log[move] = list.map(({ t, d, w, r }) => ({ t, d, w, r }))
  }
  if (data.body !== undefined) {
    if (!Array.isArray(data.body) || !data.body.every(isBody)) throw new Error('Damaged measurements')
    state.body = data.body.map(({ d, v }) => ({ d, v: { ...v } })).sort(byDate)
  }
  if (isObject(data.tools)) {
    for (const [slot, id] of Object.entries(data.tools)) if (typeof id === 'string') state.tools[slot] = id
  }
  const week = data.week
  if (isObject(week) && typeof week.start === 'string' && /^\d{4}-\d\d-\d\d$/.test(week.start)) {
    if (week.type === 'machine' || week.type === 'free') state.week = { start: week.start, type: week.type }
  }
  return state
}

/** يضيف جولات النسخة إلى الموجود. ما على الجوال يبقى كما هو عند التعارض. */
export function merge(current: State, backup: State): State {
  const log = { ...current.log }
  for (const [move, list] of Object.entries(backup.log)) {
    const known = new Set((log[move] ?? []).map((e) => e.t))
    log[move] = [...(log[move] ?? []), ...list.filter((e) => !known.has(e.t))].sort((a, b) => a.t - b.t)
  }
  const dates = new Set(current.body.map((b) => b.d))
  const body = [...current.body, ...backup.body.filter((b) => !dates.has(b.d))].sort(byDate)
  return { v: 1, week: current.week ?? backup.week, tools: { ...backup.tools, ...current.tools }, log, body }
}

export const count = (state: State) => Object.values(state.log).reduce((n, list) => n + list.length, 0)

type Box = Pick<Storage, 'getItem' | 'setItem'>

export function load(box: Box): State {
  const text = box.getItem(KEY)
  if (text === null) return empty()
  try {
    return parse(text)
  } catch {
    // لا نكتب فوق سجل لم نفهمه: نحتفظ به كما هو في مكان آخر.
    box.setItem(`${KEY}-damaged-${Date.now()}`, text)
    return empty()
  }
}

export const save = (box: Box, state: State) => box.setItem(KEY, JSON.stringify(state))
