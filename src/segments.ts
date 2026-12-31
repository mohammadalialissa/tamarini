import type { Reading } from './inbody.ts'
import { covers, latin, middle, type Word } from './words.ts'

/** أجزاء الجسم في التحليل المقطعي. اليمين يمين صاحب الورقة. */
export const PARTS = [
  { id: 'ra', name: 'الذراع اليمين' },
  { id: 'la', name: 'الذراع اليسار' },
  { id: 't', name: 'البطن والجذع' },
  { id: 'rl', name: 'الرجل اليمين' },
  { id: 'll', name: 'الرجل اليسار' },
] as const
/** أرقام كل جزء. ورقة InBody تطبع النسبة من المثالي (mi وfi)، والإيصال يطبع نسبة الدهون في الجزء نفسه (fp). */
export const LAYERS = [
  { id: 'm', name: 'العضل', unit: 'كجم', min: 0.2, max: 90 },
  { id: 'mi', name: 'العضل', unit: '%', min: 20, max: 300 },
  { id: 'f', name: 'الدهون', unit: 'كجم', min: 0.1, max: 90 },
  { id: 'fi', name: 'الدهون', unit: '%', min: 5, max: 990 },
  { id: 'fp', name: 'الدهون', unit: '%', min: 1, max: 80 },
] as const
export type Part = (typeof PARTS)[number]['id']
export type Layer = (typeof LAYERS)[number]['id']
export type Cell = `${Layer}-${Part}`
export type Parts = Partial<Record<Cell, number>>
export const CELLS = LAYERS.flatMap((layer) => PARTS.map((part) => ({ id: `${layer.id}-${part.id}` as Cell, layer, part })))

interface Printed { value: number; at: Word; x: number; y: number; h: number; sure: boolean }
type Figure = Partial<Record<Part, Printed>> & { t: Printed }

const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by
const digits = (text: string) => text.replace(/\D/g, '')

/** الأرقام المطبوعة بوحدتها: «2.71kg» أو «88.4%». الباقي في الورقة أسماء وتدريج. */
function printed(passes: Word[][], pattern: RegExp) {
  const out: Printed[] = []
  const all = passes.map((words) => words.filter((w) => /\d/.test(w.text)).map((w) => ({ ...w, text: latin(w.text) })))
  for (const [i, words] of all.entries()) for (const at of words) {
    const match = pattern.exec(at.text)
    if (!match || out.some((o) => covers(o.at, at))) continue
    // القراءة الثانية تلخبط الوحدة غالبا، لكن بداية أرقامها تؤكد: 2719 هي 2.71kg.
    const sure = all.some((other, j) => j !== i && other.some((w) => covers(w, at) && digits(w.text).startsWith(digits(match[1]))))
    out.push({ value: Number(match[1].replace('-', '.')), at, ...middle(at), sure })
  }
  return out
}

/** مجسم ورقة InBody: ذراعين فوق، والجذع بينهم تحت، ورجلين تحته. واحد للعضل وواحد للدهون. */
export function readFigures(passes: Word[][], { ffm, fm }: Reading['values']): Pick<Reading, 'parts' | 'doubt'> {
  const parts: Parts = {}
  const doubt: Cell[] = []
  const kilos = printed(passes, /^\D{0,2}(\d{1,2}[.-]\d{1,2})%?(?:kg|k|g)\w?\D*$/i)
  const percents = printed(passes, /^\D{0,2}(\d{2,3}[.-]\d)%/)
  const figures: Figure[] = []
  for (const t of kilos) for (const a of kilos) for (const b of kilos) {
    const wide = b.x - a.x
    if (wide < 4 * t.h || wide > 24 * t.h || !near(a.y, b.y, 0.6 * t.h + 0.05 * wide) || !near((a.x + b.x) / 2, t.x, 0.2 * wide)) continue
    const drop = t.y - (a.y + b.y) / 2
    if (Math.abs(drop) < 2 * t.h || Math.abs(drop) > 14 * t.h || Math.max(a.value, b.value) > 0.7 * t.value || !near(a.value / b.value, 1, 0.5)) continue
    // الطرفان الباقيان على نفس المسافة من الجهة الثانية.
    const slant = 2 * (t.x - (a.x + b.x) / 2)
    const across = (limb: Printed) => kilos.find((k) => near(k.x, limb.x + slant, 1.6 * t.h) && near(k.y, limb.y + 2 * drop, 1.6 * t.h) && k.value < 0.7 * t.value)
    const [[la, ra], [ll, rl]] = drop > 0 ? [[a, b], [across(a), across(b)]] : [[across(a), across(b)], [a, b]]
    figures.push({ la, ra, t, ll, rl })
  }
  const full = (figure: Figure) => PARTS.filter((p) => figure[p.id]).length
  const sum = (figure: Figure) => PARTS.reduce((n, p) => n + (figure[p.id]?.value ?? 0), 0)
  /** مجموع الأجزاء قريب من كتلة الجسم كله، وبهذا نفرق مجسم العضل عن مجسم الدهون. */
  const pick = (total: number | undefined, low: number, high: number) =>
    total === undefined ? undefined : figures.filter((f) => full(f) > 3 && sum(f) > (full(f) < 5 ? 0.6 : low) * total && sum(f) < high * total).sort((x, y) => full(y) - full(x))[0]

  for (const [figure, kg, share] of [[pick(ffm, 0.72, 0.98), 'm', 'mi'], [pick(fm, 0.75, 1.08), 'f', 'fi']] as const) {
    if (!figure) continue
    const { h } = figure.t
    const under = (k?: Printed) => k && percents.find((p) => near(p.x, k.x, 1.8 * h) && p.y - k.y > 0.7 * h && p.y - k.y < 2.6 * h)
    const flip = mirrored(passes, figure)
    // المثالي واحد لليمين واليسار، فالفرق بين النسبتين نفس الفرق بين الكيلوين. هذا يؤكد أربعة أرقام مرة وحدة.
    const agree = (one: Part, two: Part) => {
      const [a, b, p, q] = [figure[one], figure[two], under(figure[one]), under(figure[two])]
      if (!a || !b || !p || !q) return false
      const step = kg === 'm' ? 0.005 : 0.05
      return near(a.value / b.value, p.value / q.value, (1.2 * step * (1 + a.value / b.value)) / b.value + 0.002)
    }
    const limbs = { a: agree('ra', 'la'), l: agree('rl', 'll') }
    for (const { id } of PARTS) {
      const name = flip && id !== 't' ? (`${id[0] === 'r' ? 'l' : 'r'}${id[1]}` as Part) : id
      const proven = id !== 't' && limbs[id[1] as 'a' | 'l']
      for (const [layer, read] of [[kg, figure[id]], [share, under(figure[id])]] as const) {
        if (!read) continue
        parts[`${layer}-${name}`] = read.value
        if (!proven && !read.sure) doubt.push(`${layer}-${name}`)
      }
    }
  }
  return { parts, doubt }
}

/** أغلب الأوراق تطبع اليمين يمين الصفحة. إذا كلمة «يمين» مطبوعة يسار المجسم نعكس. */
function mirrored(passes: Word[][], { t, la, ra, ll, rl }: Figure) {
  const reach = Math.max(ra?.x ?? 0, rl?.x ?? 0) - Math.min(la?.x ?? Infinity, ll?.x ?? Infinity)
  const side = (name: RegExp) => passes.flat().map((w) => ({ text: w.text, ...middle(w) })).find((w) => name.test(w.text) && near(w.y, t.y, reach) && near(w.x, t.x, 0.95 * reach))
  const [right, left] = [side(/^(يمين|right)$/i), side(/^(يسار|left)$/i)]
  return Boolean(right && left && right.x < t.x && left.x > t.x)
}
