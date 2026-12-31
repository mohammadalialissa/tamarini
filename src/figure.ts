import { buildOf, heightOf, levelOf, type Build, type Level, type Side } from './build.ts'
import { h, icon, s } from './dom.ts'
import { LAYERS, PARTS, type Layer, type Part } from './segments.ts'
import type { Shape } from './shape.ts'
import { figureOf, type Body, type State } from './store.ts'

export type { Side } from './build.ts'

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

const LEVELS: Record<Level, [name: string, icon: 'down' | 'check' | 'up']> = { low: ['أقل', 'down'], normal: ['طبيعي', 'check'], high: ['أعلى', 'up'] }

/** الجسم مقسوم خمسة أجزاء، مثل المراية: يمينك يمين الشاشة. */
export function segments(state: State, side: Side, choose: (side: Side) => void, dateText: (d: string) => string): HTMLElement[] {
  const found = figureOf(state)
  if (!found) return []
  const { now, before, own } = found
  const height = heightOf(state.body, now)
  const [low, high] = RANGE[side][own ? 'own' : 'ideal']
  const part = ({ id, name }: (typeof PARTS)[number]) => {
    const { percent, kilos } = read(now, id, side)
    const old = before && read(before, id, side)
    const heavy = kilos !== undefined && old?.kilos !== undefined
    const [a, b] = heavy ? [old.kilos, kilos] : [old?.percent, percent]
    const by = a === undefined || b === undefined ? null : round(b - a, 2)
    const better = by !== null && by > 0 === (side === 'muscle')
    const level = levelOf(now, id, side, height)
    return h(
      'div',
      { class: `part ${id}` },
      h('span', { class: 'name' }, name),
      percent !== undefined ? h('b', { class: 'num' }, `${percent}%`) : h('b', { class: 'num' }, kilos ?? '—'),
      level && h('span', { class: `level ${side} ${level}` }, icon(LEVELS[level][1], 12), h('span', {}, LEVELS[level][0], level !== 'normal' && h('span', { class: 'than' }, ' من الطبيعي'))),
      h(
        'span',
        { class: 'kilos' },
        kilos !== undefined && h('span', {}, percent !== undefined && num(kilos), percent !== undefined ? ' كجم' : 'كجم'),
        by !== null && by !== 0 && h('span', { class: `change ${better ? 'better' : 'worse'}` }, icon(by > 0 ? 'up' : 'down', 14), h('span', {}, num(Math.abs(by)), !heavy && ' نقطة')),
      ),
    )
  }
  const strength = Object.fromEntries(PARTS.map(({ id }) => {
    const { percent } = read(now, id, side)
    const share = percent === undefined ? 0.5 : (percent - low) / (high - low)
    return [id, round(0.2 + 0.8 * Math.min(1, Math.max(0, share)), 2)]
  })) as Record<Part, number>
  const image = (name: string, opacity = 1) => h('img', { src: `img/${name}.webp`, alt: '', width: 560, height: 1050, style: `opacity: ${opacity}` })
  const figure = h('div', { class: 'figure', 'aria-hidden': 'true' }, h('div', { class: 'plain' }, image('body'), ...PARTS.map(({ id }) => image(`body-${id}`, strength[id]))))
  // خط من البطن إلى رقمه، لأن مكانه على جنب.
  const line = s('svg', { class: 'line', viewBox: '0 0 560 1050', 'aria-hidden': 'true' }, s('circle', { cx: 300, cy: 440, r: 9 }), s('path', { d: 'M300 440L402 646H428' }))
  const build = buildOf(now, height)
  if (build) void draw(figure, build, strength)
  const button = (value: Side, label: string) => h('button', { 'aria-pressed': String(side === value), onclick: () => choose(value) }, label)
  return [
    h(
      'section',
      { class: 'segments', 'aria-label': 'تحليل الجسم حسب الأجزاء' },
      h('div', { class: 'pair', role: 'group', 'aria-label': 'وش تبي تشوف' }, button('muscle', 'العضلات'), button('fat', 'الدهون')),
      h('div', { class: 'body' }, figure, line, ...PARTS.map(part)),
      h('p', { class: 'soft' }, now.d !== state.body.at(-1)!.d && `الأجزاء من قياس ${dateText(now.d)}. `, meaning(side, own)),
      h('p', { class: 'soft shaped' }, 'شكل الجسم تقريبي، مرسوم من طولك وعضل ودهون كل جزء. اسحبه بإصبعك وتشوفه من كل جهة.'),
      ...[balance('الذراعين', now, 'ra', 'la', side), balance('الرجلين', now, 'rl', 'll', side)].filter((x) => x !== null),
    ),
  ]
}

const meaning = (side: Side, own: boolean) =>
  side === 'muscle'
    ? own ? 'النسبة توضح كم من الجزء صافي بدون دهون. الإيصال ما يطبع الطبيعي لكل جزء، فحسبناه تقريبًا من طولك.' : 'النسبة من العضل الطبيعي لجسمك، و100% هي الطبيعي.'
    : own ? 'النسبة توضح كم من الجزء دهون، والطبيعي في الإيصال من 10% إلى 21%.' : 'النسبة من الدهون الطبيعية لجسمك، و100% هي الطبيعي.'

/** مجسم واحد ينتقل مع كل رسم للصفحة، لأن سفاري يحدد عدد لوحات الرسم. */
let shape: Shape | null = null
let loading: Promise<Shape> | null = null
let shown = ''
let latest: HTMLElement | null = null

/** يحل شكل جسمه محل الصورة الثابتة. إذا تعذر الرسم تبقى الصورة. */
async function draw(figure: HTMLElement, build: Build, strength: Record<Part, number>) {
  latest = figure
  if (shape?.lost) shape = loading = null
  try {
    // تبديل العضلات والدهون ما ينتظر شيئا، حتى ما ترمش الصورة.
    if (!shape) {
      loading ??= import('./shape.ts').then(({ Shape }) => Shape.load(h('canvas')))
      const ready = await loading
      if (latest !== figure || !figure.isConnected) return
      shape = ready
      shown = ''
    } else await null
  } catch (error) {
    loading = null
    return console.error(error)
  }
  const body = shape
  figure.append(body.canvas)
  figure.closest('.segments')!.classList.add('live')
  body.color(strength)
  const key = JSON.stringify(build)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const fresh = shown !== key
  shown = key
  if (fresh && !calm) body.morph(build, 1.1, () => shown !== key || shape !== body)
  else {
    if (fresh) body.form(build)
    body.render()
  }
  spin(figure, body)
}

/** اللف بالإصبع. لما يرفعه يرجع الجسم لقدام، حتى تبقى أسماء اليمين واليسار صحيحة. */
function spin(figure: HTMLElement, body: Shape) {
  let [from, turn, held] = [0, 0, false]
  figure.addEventListener('pointerdown', (e) => {
    figure.setPointerCapture(e.pointerId)
    ;[from, held] = [e.clientX - turn * 70, true]
  })
  figure.addEventListener('pointermove', (e) => {
    if (!held) return
    turn = (e.clientX - from) / 70
    body.render(turn)
  })
  const drop = () => {
    if (!held) return
    held = false
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    const back = () => {
      if (held || latest !== figure) return
      turn = Math.abs(turn) < 0.01 ? 0 : turn * 0.86
      body.render(turn)
      if (turn) requestAnimationFrame(back)
    }
    back()
  }
  figure.addEventListener('pointerup', drop)
  figure.addEventListener('pointercancel', drop)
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
