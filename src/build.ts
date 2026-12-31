import { PARTS, type Layer, type Part } from './segments.ts'
import type { Body } from './store.ts'

export type Side = 'muscle' | 'fat'
/** أقل من الطبيعي، طبيعي، أعلى من الطبيعي. */
export type Level = 'low' | 'normal' | 'high'

/** عضل ودهون كل جزء بالكيلو، وطول صاحبها بالمتر. منها ينرسم شكل الجسم. */
export interface Build {
  height: number
  parts: Record<Part, { lean: number; fat: number }>
}

/** الطبيعي في ورقة InBody، كنسبة من المثالي. الذراعان مداهما أوسع. */
const IDEAL = { arm: [85, 115], rest: [90, 110], fat: [80, 160] } as const
/** الطبيعي لنسبة دهون الرجل كما يطبعه الإيصال. */
const FAT_SHARE = [10, 21] as const
/** حصة كل جزء من عضل الجسم الطبيعي. */
const SHARE = { a: 0.064, t: 0.512, l: 0.18 } as const
/** الوزن المثالي للرجل: كتلة 22، منها 15% دهون. */
const leanFor = (height: number) => 22 * height ** 2 * 0.85

const read = (body: Body, layer: Layer, part: Part) => body.p?.[`${layer}-${part}`]
const kind = (part: Part) => (part === 't' ? 't' : part[1]) as keyof typeof SHARE
const place = (n: number, [low, high]: readonly [number, number]): Level => (n < low ? 'low' : n > high ? 'high' : 'normal')

/** الطول ما ينطلب من المستخدم: نعرفه من الوزن ومؤشر الكتلة في أي ورقة. */
export function heightOf(all: Body[], now: Body) {
  const known = [now, ...all.toReversed()].find((b) => b.v.w && b.v.bmi)
  return known ? Math.sqrt(known.v.w! / known.v.bmi!) : null
}

/**
 * حكم الجزء. ورقة InBody تطبع نسبته من المثالي، فالحكم نفس حكمها. الإيصال يطبع
 * الكيلو فقط، فنقارن حصة الجزء من عضل الجسم بالطبيعي لنفس الطول.
 */
export function levelOf(body: Body, part: Part, side: Side, height: number | null): Level | null {
  if (side === 'fat') {
    const [inside, ideal] = [read(body, 'fp', part), read(body, 'fi', part)]
    return inside !== undefined ? place(inside, FAT_SHARE) : ideal !== undefined ? place(ideal, IDEAL.fat) : null
  }
  const range = kind(part) === 'a' ? IDEAL.arm : IDEAL.rest
  const ideal = read(body, 'mi', part)
  if (ideal !== undefined) return place(ideal, range)
  const kilos = PARTS.map((p) => read(body, 'm', p.id))
  const lean = body.v.ffm ?? (body.v.w && body.v.fm ? body.v.w - body.v.fm : undefined)
  if (!height || !lean || kilos.includes(undefined)) return null
  const all = kilos.reduce<number>((n, k) => n + k!, 0)
  return place((100 * lean * read(body, 'm', part)!) / all / (SHARE[kind(part)] * leanFor(height)), range)
}

/** أرقام الرسم. الطرف اللي ما انقرأ نأخذ له رقم أخوه، وبدون الجذع ما نرسم. */
export function buildOf(body: Body, height: number | null): Build | null {
  const one = (part: Part) => {
    const lean = read(body, 'm', part)
    const [kilos, inside] = [read(body, 'f', part), read(body, 'fp', part)]
    const fat = kilos ?? (lean !== undefined && inside !== undefined ? (lean * inside) / (100 - inside) : undefined)
    return lean !== undefined && fat !== undefined ? { lean, fat } : null
  }
  const [ra, la, t, rl, ll] = PARTS.map((p) => one(p.id))
  const [arm, leg] = [ra ?? la, rl ?? ll]
  return arm && leg && t ? { height: height ?? 1.72, parts: { ra: ra ?? arm, la: la ?? arm, t, rl: rl ?? leg, ll: ll ?? leg } } : null
}
