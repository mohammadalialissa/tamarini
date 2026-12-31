import { h, icon } from './dom.ts'
import { LAYERS, PARTS, type Layer, type Part } from './segments.ts'
import { figureOf, type Body, type State } from './store.ts'

export type Side = 'muscle' | 'fat'

const num = (text: string | number) => h('span', { class: 'num' }, text)
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits

/** رقم الجزء كما في الورقة: النسبة أولا، والكيلو معها إذا انطبع. */
function read(body: Body, part: Part, side: Side) {
  const at = (layer: Layer) => body.p?.[`${layer}-${part}`]
  const inside = at('fp')
  if (side === 'fat') return { percent: inside ?? at('fi'), kilos: at('f') }
  return { percent: at('mi') ?? (inside === undefined ? undefined : round(100 - inside)), kilos: at('m') }
}

/** قوة لون الجزء من نسبته، بمقياس ثابت حتى تتقارن الأشهر ببعض. */
const RANGE = { muscle: { own: [65, 95], ideal: [65, 110] }, fat: { own: [5, 35], ideal: [80, 260] } } as const

/** الجسم مقسوم خمسة أجزاء، مثل المراية: يمينك يمين الشاشة. */
export function segments(state: State, side: Side, choose: (side: Side) => void, dateText: (d: string) => string): HTMLElement[] {
  const found = figureOf(state)
  if (!found) return []
  const { now, before, own } = found
  const [low, high] = RANGE[side][own ? 'own' : 'ideal']
  const part = ({ id, name }: (typeof PARTS)[number]) => {
    const { percent, kilos } = read(now, id, side)
    const old = before && read(before, id, side)
    const heavy = side === 'muscle' && kilos !== undefined && old?.kilos !== undefined
    const [a, b] = heavy ? [old.kilos, kilos] : [old?.percent, percent]
    const by = a === undefined || b === undefined ? null : round(b - a, 2)
    const better = by !== null && by > 0 === (side === 'muscle')
    return h(
      'div',
      { class: `part ${id}` },
      h('span', { class: 'name' }, name),
      percent !== undefined ? h('b', { class: 'num' }, `${percent}%`) : h('b', { class: 'num' }, kilos ?? '—'),
      kilos !== undefined && h('span', { class: 'kilos' }, percent !== undefined && num(kilos), percent !== undefined ? ' كجم' : 'كجم'),
      by !== null && by !== 0 && h('span', { class: `change ${better ? 'better' : 'worse'}` }, icon(by > 0 ? 'up' : 'down', 14), h('span', {}, num(Math.abs(by)), heavy ? ' كجم' : ' نقطة')),
    )
  }
  const light = (id: Part) => {
    const { percent } = read(now, id, side)
    const share = percent === undefined ? 0.5 : (percent - low) / (high - low)
    return h('img', { src: `img/body-${id}.webp`, alt: '', width: 560, height: 1050, style: `opacity: ${round(0.2 + 0.8 * Math.min(1, Math.max(0, share)), 2)}` })
  }
  const meaning = side === 'muscle'
    ? own ? 'النسبة توضح كم من الجزء صافي بدون دهون.' : 'النسبة من العضل الطبيعي لجسمك، و100% هي الطبيعي.'
    : own ? 'النسبة توضح كم من الجزء دهون.' : 'النسبة من الدهون الطبيعية لجسمك، و100% هي الطبيعي.'
  const button = (value: Side, label: string) => h('button', { 'aria-pressed': String(side === value), onclick: () => choose(value) }, label)
  return [
    h(
      'section',
      { class: 'segments', 'aria-label': 'تحليل الجسم حسب الأجزاء' },
      h('div', { class: 'pair', role: 'group', 'aria-label': 'وش تبي تشوف' }, button('muscle', 'العضلات'), button('fat', 'الدهون')),
      h('div', { class: 'body' }, h('div', { class: 'figure', 'aria-hidden': 'true' }, h('img', { src: 'img/body.webp', alt: '', width: 560, height: 1050 }), ...PARTS.map((p) => light(p.id))), ...PARTS.map(part)),
      h('p', { class: 'soft' }, `${now.d === state.body.at(-1)!.d ? '' : `الأجزاء من قياس ${dateText(now.d)}. `}${meaning} كل ما زادت، زاد لون الجزء.`),
      ...[balance('الذراعين', now, 'ra', 'la', side), balance('الرجلين', now, 'rl', 'll', side)].filter((x) => x !== null),
    ),
  ]
}

/** مقارنة اليمين باليسار بنفس الوحدة المطبوعة. */
function balance(title: string, body: Body, right: Part, left: Part, side: Side) {
  const layers: Layer[] = side === 'muscle' ? ['m', 'mi'] : ['fp', 'fi', 'f']
  const layer = layers.find((l) => body.p?.[`${l}-${right}`] && body.p[`${l}-${left}`])
  if (!layer) return null
  const [r, l] = [body.p![`${layer}-${right}`]!, body.p![`${layer}-${left}`]!]
  const most = Math.max(r, l)
  const gap = round((100 * Math.abs(r - l)) / Math.min(r, l))
  const { unit } = LAYERS.find((x) => x.id === layer)!
  const value = (n: number) => (unit === '%' ? num(`${n}%`) : h('span', {}, num(n), ' كجم'))
  // الورق يقرّب لخانة وحدة، فأقل من 2% ممكن يكون من التقريب نفسه.
  const even = gap < 2
  const verdict = even ? ['متساوية تقريبًا'] : [r > l ? 'اليمين أعلى بـ ' : 'اليسار أعلى بـ ', num(`${gap}%`)]
  return h(
    'div',
    { class: 'balance' },
    h('p', {}, h('b', {}, title), h('span', { class: even ? 'soft' : '' }, ...verdict)),
    h('div', { class: 'bars', 'aria-hidden': 'true' }, h('i', { class: !even && r < l ? 'less' : '', style: `inline-size: ${(100 * r) / most}%` }), h('i', { class: !even && l < r ? 'less' : '', style: `inline-size: ${(100 * l) / most}%` })),
    h('p', { class: 'soft' }, h('span', {}, 'يمين ', value(r)), h('span', {}, 'يسار ', value(l))),
  )
}
