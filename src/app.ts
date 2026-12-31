import { lineChart } from './chart.ts'
import { h, icon } from './dom.ts'
import { segments, type Side } from './figure.ts'
import { METRICS, metric, type Info, type Metric, type Reading } from './inbody.ts'
import { CELLS, LAYERS, PARTS, type Cell, type Layer, type Parts } from './segments.ts'
import { download, installed, isApplePhone, progress, register } from './offline.ts'
import { DAYS, MUSCLES, alternates, everyMove, movesOf, repsOf, swapsOf, type Day, type Move, type Slot, type WeekType } from './plan.ts'
import { Rest } from './rest.ts'
import { Stage } from './stage.ts'
import * as store from './store.ts'

declare const VERSION: string

const app = document.getElementById('app')!
const tabs = document.getElementById('tabs')!
const toastBox = document.getElementById('toast')!
const PLACE = 'tamarini-place'
const WEIGHT_STEP = 2.5
const REST = 90
const TARGETS = [8, 10, 12, 15, 20]

let state = store.empty()
let muscles: Record<string, { muscles: { name: string; share: number }[] }> = {}
let editing: { move: string; t: number } | null = null
let draft: { move: string; w: string; r: string } | null = null
let allSessions = false
let choosing = false
let aiming = false
let allLifts = false
let muscle = 0
let shownMetric: Metric = 'm'
let shownSide: Side = 'muscle'
interface Sheet { photo: string; reading: Reading | null; percent: number; failed: '' | 'locked' | 'unreadable' }
let sheet: Sheet | null = null

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', options)
  return (date: Date) => f.format(date)
}
const longDate = format({ weekday: 'long', day: 'numeric', month: 'long' })
const shortDate = format({ day: 'numeric', month: 'long' })
const fullDate = format({ day: 'numeric', month: 'long', year: 'numeric' })
const monthName = format({ month: 'long' })
const monthDate = (month: string) => store.fromKey(`${month}-01`)
const today = () => store.trainingDay()
const todayKey = () => store.dateKey(today())

const counted = (n: number, one: string, two: string, few: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${one}`)
const setsText = (n: number) => counted(n, 'جولة', 'جولتين', 'جولات')
const num = (text: string | number) => h('span', { class: 'num' }, text)
const picture = (name: string, size: number) => h('img', { src: `img/${name}.webp`, alt: '', width: size, height: size, loading: 'lazy', decoding: 'async' })

let toastTimer = 0
function toast(text: string, ms = 2200) {
  toastBox.textContent = text
  toastBox.classList.add('on')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastBox.classList.remove('on'), ms)
}

/** التحديث نزل والتطبيق مستخدم الحين، فلا نعيد فتحه إلا بإذنه: ممكن فيه رقم ما انحفظ. */
function offerUpdate() {
  if (document.getElementById('update')) return
  document.body.append(h('button', { id: 'update', onclick: () => location.reload() }, 'وصل تحديث للتطبيق', h('b', {}, 'حدّث الآن')))
}

/** يحفظ أولا، ثم يعتمد التغيير. إذا فشل الحفظ لا يظهر للمستخدم كأنه نجح. */
function commit(next: store.State) {
  try {
    store.save(localStorage, next)
  } catch (error) {
    console.error(error)
    toast('ما انحفظ. ذاكرة سفاري ممتلئة أو التصفح خاص.', 6000)
    return false
  }
  state = next
  return true
}

// ---------------------------------------------------------------- التنقل

type Place = { page: 'settings' } | { page: 'progress' } | { page: 'body'; date?: string } | { page: 'report'; month: string } | { page: 'day'; day: Day } | { page: 'slot'; day: Day; slot: Slot }

function place(): Place {
  const [first, second] = location.hash.slice(1).split('/')
  if (first === 'settings') return { page: 'settings' }
  if (first === 'progress') return { page: 'progress' }
  if (first === 'report') return { page: 'report', month: /^\d{4}-(0[1-9]|1[0-2])$/.test(second) ? second : reportMonth() }
  if (first === 'body') return { page: 'body', date: state.body.some((b) => b.d === second) ? second : undefined }
  const day = DAYS.find((d) => d.id === first) ?? DAYS[today().getDay()]
  const slot = day.slots.find((s) => s.id === second)
  return slot ? { page: 'slot', day, slot } : { page: 'day', day }
}

function go(hash: string, replace = false) {
  const from = replace ? history.state?.from : place().page
  history[replace ? 'replaceState' : 'pushState']({ inside: !replace || history.state?.inside, from }, '', hash || location.pathname)
  enter()
}

function back(to: string) {
  if (history.state?.inside) history.back()
  else go(to, true)
}

/** صفحة جديدة: ننسى ما كان مفتوحا في السابقة. */
function enter() {
  editing = draft = null
  allSessions = choosing = aiming = allLifts = false
  muscle = 0
  if (sheet) URL.revokeObjectURL(sheet.photo)
  sheet = null
  try {
    localStorage.setItem(PLACE, JSON.stringify({ hash: location.hash, at: Date.now() }))
  } catch {
    // المكان تسهيل فقط.
  }
  render()
  scrollTo(0, 0)
  app.classList.remove('enter')
  void app.offsetWidth
  app.classList.add('enter')
}

function render() {
  const at = place()
  document.body.dataset.page = at.page
  const tab = at.page === 'progress' || at.page === 'report' ? 1 : at.page === 'settings' ? 2 : 0
  tabs.querySelectorAll('button').forEach((b, i) => (i === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')))
  if (at.page === 'slot') return exercisePage(at.day, at.slot)
  stage.hide()
  app.replaceChildren(
    ...(at.page === 'settings' ? settingsPage() : at.page === 'progress' ? progressPage() : at.page === 'body' ? bodyPage(at.date) : at.page === 'report' ? reportPage(at.month) : dayPage(at.day)),
  )
}

const tabButton = (hash: string, name: Parameters<typeof icon>[0], label: string) => h('button', { onclick: () => go(hash, true) }, icon(name), label)

// ---------------------------------------------------------------- اليوم

const week = () => store.weekType(state, today())

/** البديل الذي اختاره المستخدم لهذا اليوم فقط. */
const swapped = (slot: Slot) => {
  const saved = state.swap[slot.id]
  return saved?.d === todayKey() ? swapsOf(slot, week()).find((m) => m.id === saved.id) : undefined
}

const chosen = (slot: Slot) => {
  const instead = swapped(slot)
  if (instead) return instead
  const moves = movesOf(slot, week())
  return moves.find((m) => m.id === state.tools[slot.id]) ?? moves[0]
}

/** جولات اليوم بأي أداة، حتى لو بدأ بالجهاز وكمّل بالبديل. */
const setsToday = (slot: Slot) => everyMove(slot).flatMap((m) => store.entries(state, m.id)).filter((e) => e.d === todayKey())

const dateOf = (index: number) => {
  const start = store.weekStart(today())
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + index, 12)
}

function dayPage(day: Day): Node[] {
  const now = today()
  const index = DAYS.indexOf(day)
  const trained = new Set(Object.values(state.log).flatMap((list) => list.map((e) => e.d)))
  const strip = h(
    'nav',
    { class: 'week', 'aria-label': 'أيام الأسبوع' },
    ...DAYS.map((d, i) => {
      const date = dateOf(i)
      const isToday = i === now.getDay()
      const done = trained.has(store.dateKey(date))
      return h(
        'button',
        {
          class: [!d.slots.length && 'off', isToday && 'today', done && 'trained'].filter(Boolean).join(' '),
          'aria-current': d === day && 'date',
          'aria-label': `${longDate(date)}${isToday ? '، اليوم' : ''}${done ? '، تمرنت' : ''}`,
          onclick: () => go(`#${d.id}`, true),
        },
        d.name.replace(/^ال/, ''),
        h('b', { class: 'num' }, date.getDate()),
      )
    }),
  )
  const sets = day.slots.map(setsToday)
  const done = sets.filter((s) => s.length).length
  const next = day.slots.find((_, i) => !sets[i].length)
  const word = day.title ? (day.word ?? day.title) : 'راحة'
  const hero = h(
    'header',
    { class: 'hero' },
    h('h1', { 'aria-label': day.title || 'راحة', class: word.startsWith('أ') && 'hamza' }, word),
    h('div', { class: 'figure' }, h('img', { src: `img/day-${day.slots.length ? day.id : 'off'}.webp`, alt: '', width: 860, height: 940, fetchpriority: 'high' })),
    strip,
  )
  const page: Node[] = [hero]
  if (day.slots.length) {
    const lifted = store.volume(sets.flat())
    page.push(
      h(
        'section',
        { class: 'start' },
        h('p', { class: 'when' }, h('b', {}, index === now.getDay() ? 'تمرين اليوم' : longDate(dateOf(index))), h('span', {}, done ? `${done} من ${day.slots.length}` : counted(day.slots.length, 'تمرين', 'تمرينين', 'تمارين'))),
        h('div', { class: 'steps', role: 'img', 'aria-label': `خلصت ${done} من ${day.slots.length}` }, ...sets.map((s) => h('i', { class: s.length > 0 && 'on' }))),
        next
          ? h('button', { class: 'big', onclick: () => go(`#${day.id}/${next.id}`) }, icon('play', 22), `${done ? 'كمّل' : 'ابدأ'}: ${next.name}`)
          : h('p', { class: 'finished' }, icon('check', 26), 'خلصت تمرين اليوم'),
        lifted > 0 && h('p', { class: 'soft lifted' }, 'رفعت اليوم ', h('b', { class: 'num' }, lifted.toLocaleString('en-US')), ` كجم في ${setsText(sets.flat().length)}`),
      ),
    )
  } else {
    const after = [...DAYS.slice(index + 1), ...DAYS].find((d) => d.slots.length)!
    page.push(
      h(
        'section',
        { class: 'start' },
        h('p', { class: 'when' }, h('b', {}, longDate(dateOf(index)))),
        h('p', { class: 'soft' }, 'عضلك يكبر وأنت مرتاح.'),
        h('button', { class: 'big plain', onclick: () => go(`#${after.id}`, true) }, `الجاي: ${after.name}، ${after.title}`),
      ),
    )
  }
  if (isApplePhone() && !installed()) {
    page.push(
      h(
        'p',
        { class: 'card note' },
        h('b', {}, 'أضف التطبيق للشاشة الرئيسية قبل ما تسجل'),
        'افتح قائمة المشاركة في سفاري، ثم «إضافة إلى الشاشة الرئيسية». اللي تسجله هنا في سفاري ما ينتقل للأيقونة.',
      ),
    )
  }
  if (store.measureDue(state, now)) {
    page.push(
      h(
        'button',
        { class: 'card due', onclick: () => go('#body') },
        icon('chart', 26),
        h('span', {}, h('b', {}, `إن بدي ${monthName(now)}`), h('span', { class: 'soft' }, 'بداية شهر جديد. صوّر ورقتك وشوف تطورك.')),
        icon('next', 20),
      ),
    )
  }
  if (alternates(day)) page.push(weekSwitch())
  if (day.slots.length) page.push(h('ol', { class: 'rows' }, ...day.slots.map((slot, i) => slotRow(day, slot, i))))
  page.push(h('footer', { class: 'foot' }, offlineLine()))
  return page
}

function weekSwitch() {
  const type = week()
  const choose = (next: WeekType) => () => {
    if (commit({ ...state, week: { start: store.dateKey(store.weekStart(today())), type: next } })) render()
  }
  return h(
    'div',
    { class: 'type' },
    h(
      'div',
      { class: 'pair', role: 'group', 'aria-label': 'نوع هذا الأسبوع' },
      h('button', { 'aria-pressed': String(type === 'machine'), onclick: choose('machine') }, 'أسبوع أجهزة'),
      h('button', { 'aria-pressed': String(type === 'free'), onclick: choose('free') }, 'أسبوع حر'),
    ),
    h('p', { class: 'soft' }, 'يتبدل تلقائيًا كل أحد.'),
  )
}

function slotRow(day: Day, slot: Slot, i: number) {
  const move = chosen(slot)
  const mine = setsToday(slot)
  const done = mine.length > 0
  const sets = done ? mine : store.sessions(state, move.id)[0]?.sets
  const top = sets && store.best(sets)
  const tool = swapped(slot) ? `البديل: ${move.name ?? move.tool}` : move.tool
  return h(
    'li',
    { style: `--i:${i}` },
    h(
      'button',
      { class: done && 'done', onclick: () => go(`#${day.id}/${slot.id}`) },
      h('span', { class: 'shot' }, picture(move.id, 300), done && h('span', { class: 'tick' }, icon('check', 18))),
      h('span', { class: 'what' }, h('span', { class: 'name' }, slot.name), h('span', { class: 'soft' }, done ? `اليوم: ${setsText(mine.length)}` : tool)),
      top
        ? h('span', { class: 'last' }, top.w ? h('b', { class: 'num' }, top.w) : h('b', { class: 'word' }, 'وزن الجسم'), h('span', { class: 'soft' }, top.w ? 'كجم × ' : '× ', num(top.r)))
        : icon('next', 20),
    ),
  )
}

function offlineLine() {
  const line = h('p', { class: 'soft', id: 'offline' })
  fillOffline(line)
  return line
}

function fillOffline(line: HTMLElement) {
  const { state: s, percent } = progress
  line.replaceChildren(
    ...(s === 'loading'
      ? ['ينزّل الحركات للاستخدام بدون نت: ', num(`${percent}%`)]
      : s === 'ready'
        ? ['جاهز للاستخدام بدون نت']
        : s === 'failed'
          ? ['وقف تنزيل الحركات. ', h('button', { class: 'link', onclick: startDownload }, 'كمّل التنزيل')]
          : place().page === 'settings'
            ? ['التنزيل يبدأ لما تفتح التطبيق من أيقونته في الشاشة الرئيسية.']
            : []),
  )
}

const startDownload = () =>
  void download(() => {
    const line = document.getElementById('offline')
    if (line) fillOffline(line)
  })

// ---------------------------------------------------------------- التمرين

const stage = new Stage((hit) => pickMuscle(hit === muscle ? 0 : hit))

function pickMuscle(index: number) {
  muscle = index
  stage.select(index)
  document.querySelectorAll('.muscles button').forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === muscle)))
}

function exercisePage(day: Day, slot: Slot) {
  const moves = movesOf(slot, week())
  const move = chosen(slot)
  const info = muscles[move.id]?.muscles ?? []
  const index = day.slots.indexOf(slot)
  const next = day.slots[index + 1]
  const all = store.sessions(state, move.id)
  const now = all[0]?.d === todayKey() ? all[0] : undefined
  const past = now ? all.slice(1) : all

  if (draft?.move !== move.id) {
    const from = now?.sets.at(-1) ?? past[0]?.sets[0]
    draft = { move: move.id, w: from?.w ? String(from.w) : '', r: from ? String(from.r) : '' }
  }

  const bar = h(
    'nav',
    { class: 'bar' },
    h('button', { class: 'round', 'aria-label': `رجوع إلى ${day.name}`, onclick: () => back(`#${day.id}`) }, icon('back')),
    h('div', { class: 'steps', role: 'img', 'aria-label': `التمرين ${index + 1} من ${day.slots.length}` }, ...day.slots.map((s, i) => h('i', { class: [setsToday(s).length > 0 && 'on', i === index && 'here'].filter(Boolean).join(' ') }))),
  )
  const instead = swapped(slot)
  const title = h(
    'header',
    { class: 'title' },
    h('h1', {}, move.name ?? slot.name),
    h(
      'div',
      { class: 'tool' },
      h('p', { class: 'soft' }, instead ? (move.name ? `بديل اليوم عن ${slot.name}` : `${move.tool}، بديل اليوم`) : moves.length === 1 && move.tool),
      h('button', { 'aria-expanded': String(choosing), onclick: () => { choosing = !choosing; render() } }, icon('swap', 18), instead ? 'رجّع أو غيّر' : 'مشغول؟ اعرض البديل'),
    ),
    h(
      'div',
      { class: 'muscles', role: 'group', 'aria-label': 'العضلات الشغالة' },
      ...info.slice(0, 4).map((m, i) =>
        h('button', { 'aria-pressed': String(muscle === i + 1), style: `--share:${m.share}`, onclick: () => pickMuscle(muscle === i + 1 ? 0 : i + 1) }, MUSCLES[m.name] ?? m.name),
      ),
    ),
  )
  const tools =
    !instead &&
    moves.length > 1 &&
    h(
      'div',
      { class: 'pair tools', role: 'group', 'aria-label': 'الأداة' },
      ...moves.map((m) =>
        h(
          'button',
          {
            'aria-pressed': String(m === move),
            onclick: () => {
              if (m === move || !commit({ ...state, tools: { ...state.tools, [slot.id]: m.id } })) return
              editing = draft = null
              allSessions = false
              muscle = 0
              render()
            },
          },
          m.tool,
        ),
      ),
    )

  const content = [title, choosing && swapList(slot, move), tools, !now && past[0] && advice(slot, past[0]), setForm(day, slot, move.id, now?.sets.length ?? 0), setTiles(move.id, now, past[0]), now && nextTime(slot, now, past[0])].filter(Boolean) as Node[]
  if (next) {
    content.push(
      h('button', { class: 'card up-next', onclick: () => go(`#${day.id}/${next.id}`, true) }, h('span', { class: 'shot' }, picture(chosen(next).id, 300)), h('span', {}, h('span', { class: 'soft' }, 'التالي'), h('b', {}, next.name)), icon('next', 20)),
    )
  }
  content.push(...pastSessions(move.id, past))

  // المجسم يبقى في مكانه عند إعادة الرسم، حتى لا يومض مع كل جولة.
  if (stage.element.parentNode === app) {
    app.firstChild!.replaceWith(bar)
    while (stage.element.nextSibling) stage.element.nextSibling.remove()
    app.append(...content)
  } else {
    app.replaceChildren(bar, stage.element, ...content)
  }
  void stage.show(move.id, `${move.name ?? slot.name}، ${move.tool}`, info.map((m) => m.share))
}

/** بدائل لنفس العضلة. الاختيار لليوم فقط، والجدول ما يتغير. */
function swapList(slot: Slot, move: Move) {
  const pick = (id: string | null) => () => {
    const kept = Object.entries(state.swap).filter(([key, x]) => key !== slot.id && x.d === todayKey())
    if (!commit({ ...state, swap: Object.fromEntries(id ? [...kept, [slot.id, { d: todayKey(), id }]] : kept) })) return
    editing = draft = null
    allSessions = choosing = false
    muscle = 0
    render()
    scrollTo(0, 0)
  }
  const option = (m: Move, note: string, id: string | null) =>
    h('li', {}, h('button', { onclick: pick(id) }, h('span', { class: 'shot' }, picture(m.id, 300)), h('span', {}, h('b', {}, m.name ?? slot.name), h('span', { class: 'soft' }, note)), icon('next', 18)))
  const mine = movesOf(slot, week())
  const own = mine.find((m) => m.id === state.tools[slot.id]) ?? mine[0]
  return h(
    'section',
    { class: 'card swaps', 'aria-label': 'البدائل' },
    h('p', { class: 'soft' }, 'نفس العضلة بأداة ثانية، لليوم بس. جدولك ما يتغير.'),
    h('ul', { class: 'list' }, move !== own && option(own, `${own.tool}، تمرينك الأصلي`, null), ...swapsOf(slot, week()).filter((m) => m !== move).map((m) => option(m, m.tool, m.id))),
  )
}

const targetOf = (slot: Slot) => state.target[slot.id] ?? repsOf(slot)

/** هدف التكرارات الذي يُبنى عليه الاقتراح، ويتغير بضغطة. */
function aim(slot: Slot, reason: string) {
  const target = targetOf(slot)
  return [
    h('div', { class: 'why' }, h('p', { class: 'soft' }, reason), h('button', { class: 'aim', 'aria-expanded': String(aiming), 'aria-label': `هدفك ${target} تكرار، غيّره`, onclick: () => { aiming = !aiming; render() } }, 'هدفك ', num(target))),
    aiming &&
      h(
        'div',
        { class: 'pair', role: 'group', 'aria-label': 'هدف التكرارات' },
        ...TARGETS.map((n) =>
          h('button', { 'aria-pressed': String(n === target), onclick: () => { aiming = false; if (commit({ ...state, target: { ...state.target, [slot.id]: n } })) render() } }, num(n)),
        ),
      ),
  ]
}

/** اقتراح اليوم من جولات المرة السابقة. */
function advice(slot: Slot, before: store.Session) {
  const target = targetOf(slot)
  const next = store.advise(before.sets, target)
  const value = String(next.up && !next.w ? next.r : next.w)
  const id = next.w ? 'w' : 'r'
  const use = () => {
    draft![id] = value
    render()
    toast(id === 'w' ? `الوزن صار ${value} كجم` : `التكرارات صارت ${value}`)
  }
  const reason = next.up
    ? next.w
      ? `كملت ${target} في كل جولات ${next.from} كجم.`
      : `كملت ${target} في كل الجولات.`
    : `وصّل كل جولة ${target}، وبعدها نزيد.`
  return h(
    'section',
    { class: `advice ${next.up ? 'up' : ''}`, 'aria-label': 'اقتراح الوزن' },
    h(
      'div',
      { class: 'say' },
      h('span', { class: 'what' }, next.up ? 'زد اليوم إلى ' : next.w ? 'ثبّت على ' : 'وزن جسمك، ', next.up || next.w ? h('span', {}, h('b', { class: 'num' }, value), next.w ? ' كجم' : ' تكرار') : h('span', {}, h('b', { class: 'num' }, target), ' تكرار')),
      next.up && draft![id] !== value && h('button', { onclick: use }, 'حطه'),
    ),
    ...aim(slot, reason),
  )
}

/** بعد آخر جولة: إذا اكتمل الهدف نقول له من الآن يزيد المرة الجاية. */
function nextTime(slot: Slot, now: store.Session, before: store.Session | undefined) {
  const next = store.advise(now.sets, targetOf(slot))
  if (!next.up || now.sets.length < Math.max(2, before?.sets.length ?? 3)) return null
  return h('section', { class: 'advice up' }, h('div', { class: 'say' }, h('span', { class: 'what' }, 'المرة الجاية زد إلى ', h('span', {}, h('b', { class: 'num' }, next.w || next.r), next.w ? ' كجم' : ' تكرار'))), ...aim(slot, 'كملت هدفك في كل الجولات.'))
}

const rest = new Rest(
  (hash) => location.hash !== hash && go(hash, place().page === 'slot'),
  (slot, seconds) => void commit({ ...state, rest: { ...state.rest, [slot]: seconds } }),
)

/** مربع رقم كبير بزرين، وفوقه لوحة أرقام الجوال عند اللمس. */
function setForm(day: Day, slot: Slot, move: string, done: number) {
  const current = draft!
  const message = h('p', { class: 'message', role: 'alert' })
  const field = (id: 'w' | 'r', label: string, step: number, mode: string) => {
    const read = id === 'w' ? store.parseWeight : store.parseReps
    // الرقم الطويل يصغر حتى لا ينقطع.
    const fit = () => input.style.setProperty('--n', String(Math.max(2, input.value.length)))
    const input = h('input', {
      id: `field-${id}`,
      type: 'text',
      inputmode: mode,
      autocomplete: 'off',
      enterkeyhint: 'done',
      placeholder: '0',
      maxlength: 6,
      class: 'num',
      value: current[id],
      oninput: () => {
        fit()
        current[id] = input.value
        input.removeAttribute('aria-invalid')
        message.textContent = ''
      },
      onfocus: () => input.select(),
      onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && input.blur(),
    })
    const nudge = (by: number) => () => {
      const next = Math.max(id === 'w' ? 0 : 1, Math.round(((read(input.value) ?? 0) + by) * 100) / 100)
      if (read(String(next)) === null) return
      input.value = current[id] = String(next)
      fit()
      input.removeAttribute('aria-invalid')
      message.textContent = ''
    }
    fit()
    const box = h(
      'div',
      { class: 'field' },
      h('label', { for: input.id }, label),
      input,
      h(
        'div',
        { class: 'step' },
        h('button', { 'aria-label': `زد ${label} ${step}`, onclick: nudge(step) }, icon('plus')),
        h('button', { 'aria-label': `نقّص ${label} ${step}`, onclick: nudge(-step) }, icon('minus')),
      ),
    )
    return { box, input, value: () => read(input.value) }
  }
  const weight = field('w', 'الوزن (كجم)', WEIGHT_STEP, 'decimal')
  const reps = field('r', 'التكرارات', 1, 'numeric')

  const submit = () => {
    const [w, r] = [weight.value(), reps.value()]
    if (w === null) weight.input.setAttribute('aria-invalid', 'true')
    if (r === null) reps.input.setAttribute('aria-invalid', 'true')
    if (w === null || r === null) {
      message.textContent = w === null ? 'اكتب الوزن برقم، مثل 62.5. اتركه فاضي إذا بوزن جسمك.' : 'اكتب عدد التكرارات.'
      return
    }
    const before = store.entries(state, move)
    const saved = editing ? store.update(state, move, editing.t, w, r) : store.add(state, move, w, r)
    if (!commit(saved)) return
    const heaviest = before.length > 0 && w > store.best(before).w
    toast(editing ? 'انحفظ التعديل' : heaviest ? `رقم جديد: ${w} كجم، أثقل وزن لك هنا` : `انحفظت الجولة ${done + 1}`, heaviest ? 3000 : 1500)
    const fresh = !editing
    if (editing) draft = null
    editing = null
    if (fresh) rest.start(slot.id, `#${day.id}/${slot.id}`, `الجولة ${done + 2}`, state.rest[slot.id] ?? REST)
    render()
    app.querySelector('.set:last-of-type')?.classList.add('fresh')
    if (fresh) document.getElementById('save')?.scrollIntoView({ block: 'nearest' })
  }
  const cancel = () => {
    editing = draft = null
    render()
  }
  const drop = () => {
    if (!editing || !commit(store.remove(state, move, editing.t))) return
    toast('انحذفت الجولة')
    cancel()
  }
  return h(
    'section',
    { class: 'form', 'aria-label': 'تسجيل جولة' },
    h('div', { class: 'fields' }, weight.box, reps.box),
    message,
    h('button', { class: 'big', id: 'save', onclick: submit }, editing ? 'احفظ التعديل' : `سجّل الجولة ${done + 1}`),
    editing && h('div', { class: 'fields' }, h('button', { class: 'big plain', onclick: drop }, 'احذف الجولة'), h('button', { class: 'big plain', onclick: cancel }, 'إلغاء')),
  )
}

const edit = (move: string, e: store.Entry) => () => {
  editing = { move, t: e.t }
  draft = { move, w: e.w ? String(e.w) : '', r: String(e.r) }
  render()
  document.querySelector('.form')?.scrollIntoView({ block: 'nearest' })
}

const tile = (e: store.Entry) => [e.w ? h('b', { class: 'num' }, e.w) : h('b', { class: 'word' }, 'وزن الجسم'), h('span', {}, e.w ? 'كجم × ' : '× ', num(e.r))]

/** جولات اليوم، وبعدها جولات المرة السابقة خافتة للمقارنة. */
function setTiles(move: string, now: store.Session | undefined, before: store.Session | undefined) {
  const mine = now?.sets ?? []
  const goals = before?.sets.slice(mine.length) ?? []
  const box = h('section', { class: 'log', 'aria-label': 'جولات اليوم' })
  if (!mine.length && !goals.length) {
    box.append(h('p', { class: 'soft' }, 'ما سجلت هذا التمرين قبل. أول جولة تصير هدفك المرة الجاية.'))
    return box
  }
  box.append(
    h('ol', { class: 'sets' },
      ...mine.map((e, i) => h('li', { class: 'set' }, h('button', { 'aria-pressed': String(editing?.t === e.t), 'aria-label': `عدّل الجولة ${i + 1}: ${e.w || 'وزن الجسم'} في ${e.r}`, onclick: edit(move, e) }, h('span', { class: 'n' }, `جولة ${i + 1}`), ...tile(e)))),
      ...goals.map((e, i) => h('li', { class: 'goal' }, h('div', {}, h('span', { class: 'n' }, `السابقة ${mine.length + i + 1}`), ...tile(e)))),
    ),
  )
  if (goals.length) box.append(h('p', { class: 'soft' }, `جولات المرة السابقة، ${longDate(store.fromKey(before!.d))}.`))
  return box
}

function pastSessions(move: string, past: store.Session[]): Node[] {
  if (!past.length) return []
  const visible = allSessions ? past : past.slice(0, 4)
  const box = h(
    'section',
    { class: 'history' },
    h('h2', {}, 'السجل'),
    ...visible.map((session) =>
      h(
        'div',
        { class: 'past' },
        h('p', { class: 'soft' }, longDate(store.fromKey(session.d))),
        h('div', {}, ...session.sets.map((e) => h('button', { 'aria-label': `عدّل: ${e.w || 'وزن الجسم'} في ${e.r}`, onclick: edit(move, e) }, ...(e.w ? [h('b', { class: 'num' }, e.w), ' × ', num(e.r)] : ['وزن الجسم × ', num(e.r)])))),
      ),
    ),
  )
  if (past.length > visible.length) box.append(h('button', { class: 'big plain', onclick: () => { allSessions = true; render() } }, `كل المرات (${past.length})`))
  return [box]
}

// ---------------------------------------------------------------- تقدمي

const amount = (n: number) => String(Math.abs(n))

/** مثبت بسهم وكلمة، لا باللون وحده. */
function changeLine(info: Info, change: store.Change | null, text = change ? `${amount(change.percent)}%` : '', unit = '') {
  if (!change) return h('span', { class: 'soft' }, 'أول قياس')
  if (!change.by) return h('span', { class: 'soft' }, 'ما تغير')
  const better = info.good && Math.sign(change.by) === info.good
  return h('span', { class: `change ${info.good ? (better ? 'better' : 'worse') : ''}` }, icon(change.by > 0 ? 'up' : 'down', 16), h('span', {}, num(text), unit))
}

function progressPage(): Node[] {
  const known = METRICS.filter((m) => store.series(state, m.id).length)
  const last = state.body.at(-1)
  const page: Node[] = [h('header', { class: 'top' }, h('h1', {}, 'تقدمي'), last && h('p', { class: 'soft' }, `آخر إن بدي: ${fullDate(store.fromKey(last.d))}`))]
  if (last) {
    const parts = segments(state, shownSide, (side) => { shownSide = side; const y = scrollY; render(); scrollTo(0, y) }, (d) => shortDate(store.fromKey(d)))
    page.push(...(parts.length ? parts : [noSegments()]), ...focus())
  }
  if (store.months(state).length) page.push(reportCard())
  if (!last) {
    page.push(
      h(
        'section',
        { class: 'card empty' },
        h('div', { class: 'figure' }, h('img', { src: 'img/day-off.webp', alt: '', width: 860, height: 940 })),
        h('h2', {}, 'صوّر ورقة الإن بدي'),
        h('p', { class: 'soft' }, 'التطبيق يقرأ أرقامها داخل جوالك، ويقارنها كل شهر ويحسب لك نسبة التطور.'),
        h('button', { class: 'big', onclick: () => go('#body') }, 'أضف أول قياس'),
      ),
    )
  } else {
    if (!known.some((m) => m.id === shownMetric)) shownMetric = known[0].id
    page.push(...summary(), h('button', { class: 'big light', onclick: () => go('#body') }, icon('plus', 22), 'قياس جديد'))
    page.push(
      h(
        'div',
        { class: 'tiles', role: 'group', 'aria-label': 'أرقام الإن بدي' },
        ...known.map((m) => {
          const now = store.latest(state, m.id)!
          return h(
            'button',
            { 'aria-pressed': String(m.id === shownMetric), onclick: () => { shownMetric = m.id; render(); document.querySelector('.chart')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) } },
            h('span', { class: 'soft' }, m.name),
            h('span', { class: 'value' }, h('b', { class: 'num' }, now.value), m.unit && h('span', { class: 'soft' }, m.unit)),
            changeLine(m, now.sinceLast),
          )
        }),
      ),
    )
    const info = metric(shownMetric)
    const now = store.latest(state, shownMetric)!
    page.push(
      h(
        'section',
        { class: 'card trend' },
        h('h2', {}, info.name),
        h('p', { class: 'soft' }, now.sinceFirst ? sentence(info, now.sinceFirst, now.first) : 'بعد القياس الجاي يبدأ الخط يتحرك.'),
        lineChart(store.series(state, shownMetric).map((p) => ({ date: store.fromKey(p.d), value: p.value })), info.unit, info.name, shortDate),
      ),
      h(
        'section',
        { class: 'history' },
        h('h2', {}, 'كل القياسات'),
        h(
          'ul',
          { class: 'list' },
          ...[...state.body].reverse().map((b) =>
            h('li', {}, h('button', { onclick: () => go(`#body/${b.d}`) }, h('span', {}, h('b', {}, fullDate(store.fromKey(b.d))), h('span', { class: 'soft' }, ...METRICS.filter((m) => ['w', 'm', 'f'].includes(m.id) && b.v[m.id] !== undefined).map((m) => h('span', {}, `${m.id === 'f' ? 'الدهون' : m.name} `, num(`${b.v[m.id]}${m.id === 'f' ? '%' : ''}`))))), icon('next', 18))),
          ),
        ),
      ),
    )
  }
  page.push(...strength())
  return page
}

function sentence(info: Info, change: store.Change, first: string) {
  const since = `من ${shortDate(store.fromKey(first))}`
  if (!change.by) return `نفس الرقم ${since}.`
  const unit = info.unit === '%' ? ' نقطة' : info.unit ? ` ${info.unit}` : ''
  return `${change.by > 0 ? 'زاد' : 'نزل'} ${amount(change.by)}${unit} (${amount(change.percent)}%) ${since}.`
}

/** أهم رقمين: العضل والدهون من أول قياس. */
/** قياس قديم انحفظ قبل ما يقرأ التطبيق الأجزاء. */
const noSegments = () =>
  h(
    'section',
    { class: 'segments' },
    h('div', { class: 'body blank' }, h('div', { class: 'figure' }, h('img', { src: 'img/body.webp', alt: '', width: 560, height: 1050 }))),
    h('div', { class: 'ask' }, h('h2', {}, 'شوف جسمك جزء جزء'), h('p', { class: 'soft' }, 'ارفع ورقة آخر قياس مرة ثانية، ويطلع هنا عضل ودهون كل ذراع ورجل والبطن.'), h('button', { class: 'big', onclick: () => go('#body') }, 'ارفع الورقة')),
  )

/** الفرق بالكيلو أو بالنقاط، لأن الرقم فوقه نسبة أصلا. */
const moved = (info: Info, change: store.Change | null) => changeLine(info, change, change ? amount(change.by) : '', info.unit === '%' ? ' نقطة' : ` ${info.unit}`)

/** أهم ثلاثة أرقام: كم من وزنك عضل، وكم دهون، والوزن نفسه. */
function focus(): Node[] {
  const [muscle, m, f, fm, w] = [store.muscleShare(state), store.latest(state, 'm'), store.latest(state, 'f'), store.latest(state, 'fm'), store.latest(state, 'w')]
  const kilos = (n: number) => [num(n), ' كجم']
  const block = (name: string, value: string, detail: (Node | string)[], line: Node) => h('div', {}, h('span', { class: 'soft' }, name), h('b', { class: 'num' }, value), h('span', { class: 'kilos' }, ...detail), line)
  const blocks = [
    m && block('العضلات', muscle ? `${muscle.value}%` : String(m.value), muscle ? kilos(m.value) : ['كجم'], moved(metric('m'), m.sinceLast)),
    f && block('الدهون', `${f.value}%`, fm?.d === f.d ? kilos(fm.value) : ['من وزنك'], moved(metric('f'), f.sinceLast)),
    w && block('الوزن', String(w.value), ['كجم'], moved(metric('w'), w.sinceLast)),
  ].filter((x) => x !== null)
  return blocks.length ? [h('section', { class: 'focus', 'aria-label': 'العضلات والدهون والوزن' }, ...blocks)] : []
}

function summary(): Node[] {
  const [m, fm] = [store.latest(state, 'm')?.sinceFirst, (store.latest(state, 'fm') ?? store.latest(state, 'f'))?.sinceFirst]
  if (!m && !fm) return []
  const block = (label: string, change: store.Change, good: 1 | -1) =>
    h('div', { class: Math.sign(change.by) === good ? 'win' : '' }, h('b', { class: 'num' }, `${change.percent > 0 ? '+' : change.percent < 0 ? '−' : ''}${amount(change.percent)}%`), h('span', {}, label))
  return [h('section', { class: 'verdict', 'aria-label': `التطور من ${shortDate(store.fromKey(state.body[0].d))}` }, m && block('العضلات', m, 1), fm && block('الدهون', fm, -1)), h('p', { class: 'soft since' }, `نسبة التطور من أول قياس، ${fullDate(store.fromKey(state.body[0].d))}.`)]
}

/** كل حركة في الجدول وبدائله، ومعها تمرينها. */
const LIFTS = new Map(DAYS.flatMap((d) => d.slots.flatMap((slot) => everyMove(slot).map((move) => [move.id, { slot, move }] as const))))

function liftRow(id: string, gain: store.Gain) {
  const { slot, move } = LIFTS.get(id)!
  const { from, to, unit, by, percent } = gain
  const tool = !move.name && !Array.isArray(slot.moves) ? `${move.tool.split('،')[0]}: ` : ''
  const story = unit === 'w' ? ['من ', num(from.w), ' إلى ', num(to.w), ' كجم'] : by ? [to.w ? `${to.w} كجم، من ` : 'من ', num(from.r), ' إلى ', num(to.r), ' تكرار'] : [to.w ? `${to.w} كجم × ` : 'وزن الجسم × ', num(to.r)]
  const size = unit === 'r' ? `${amount(by)} تكرار` : percent === null ? `${amount(by)} كجم` : num(`${amount(percent)}%`)
  return h('li', {}, h('div', {}, h('span', { class: 'shot' }, picture(id, 300)), h('span', {}, h('b', {}, move.name ?? slot.name), h('span', { class: 'soft' }, tool, ...story)), by ? h('span', { class: `change ${by > 0 ? 'better' : 'worse'}` }, icon(by > 0 ? 'up' : 'down', 16), size) : h('span', { class: 'soft' }, 'ثابت')))
}

/** تطور الأوزان: أول مرة مقابل آخر مرة. */
function strength(): Node[] {
  const list = [...LIFTS.keys()].map((id) => ({ id, gain: store.growth(state, id) })).filter((x) => x.gain).sort((a, b) => b.gain!.score - a.gain!.score)
  if (!list.length) return [h('section', { class: 'history' }, h('h2', {}, 'أوزانك'), h('p', { class: 'soft' }, 'سجل نفس التمرين في يومين مختلفين، ويطلع لك هنا كم زاد وزنك فيه.'))]
  return [h('section', { class: 'history' }, h('h2', {}, 'أوزانك'), h('p', { class: 'soft' }, 'أفضل جولة في أول مرة مقابل آخر مرة.'), h('ul', { class: 'list lifts' }, ...list.map(({ id, gain }) => liftRow(id, gain!))))]
}

// ---------------------------------------------------------------- تقرير الشهر

/** في أول عشرة أيام نعرض الشهر اللي خلص، لأن قياس بدايته يكمّله. */
function reportMonth() {
  const now = today()
  const last = store.dateKey(new Date(now.getFullYear(), now.getMonth() - 1, 1, 12)).slice(0, 7)
  return now.getDate() <= 10 && store.months(state).includes(last) ? last : store.dateKey(now).slice(0, 7)
}

function reportCard() {
  const month = reportMonth()
  return h('button', { class: 'card due report-card', onclick: () => go(`#report/${month}`) }, icon('gym', 26), h('span', {}, h('b', {}, `تقرير ${monthName(monthDate(month))}`), h('span', { class: 'soft' }, 'أيامك وأوزانك وجسمك')), icon('next', 20))
}

function reportPage(month: string): Node[] {
  const data = store.report(state, month)
  const all = store.months(state)
  const [before, after] = [all.filter((m) => m < month).at(-1), all.find((m) => m > month)]
  const turn = (to: string | undefined, name: 'back' | 'next', label: string) => h('button', { class: 'round', 'aria-label': label, disabled: !to, onclick: () => go(`#report/${to}`, true) }, icon(name))
  const page: Node[] = [
    h('nav', { class: 'bar' }, h('button', { class: 'round', 'aria-label': 'رجوع', onclick: () => back('#progress') }, icon('back'))),
    h('header', { class: 'top month' }, h('h1', {}, monthName(monthDate(month))), h('div', { class: 'months' }, h('p', { class: 'soft' }, month === todayKey().slice(0, 7) ? 'إلى اليوم' : month.slice(0, 4)), turn(before, 'back', 'الشهر السابق'), turn(after, 'next', 'الشهر التالي'))),
  ]
  if (data.sets) page.push(attendance(month, data.days), h('div', { class: 'verdict' }, h('div', {}, h('b', { class: 'num' }, data.sets), h('span', {}, data.sets >= 3 && data.sets <= 10 ? 'جولات' : 'جولة')), h('div', {}, h('b', { class: 'num' }, data.volume >= 1000 ? Math.round(data.volume / (data.volume < 100_000 ? 100 : 1000)) / (data.volume < 100_000 ? 10 : 1) : data.volume), h('span', {}, data.volume >= 1000 ? 'طن رفعتها' : 'كجم رفعتها'))))
  else page.push(h('p', { class: 'card soft' }, month === todayKey().slice(0, 7) ? 'ما سجلت تمارين هذا الشهر إلى الآن.' : 'ما سجلت تمارين في هذا الشهر.'))
  page.push(bodyReport(month, data.from, data.to))
  const lifts = data.lifts.filter((l) => LIFTS.has(l.move))
  if (data.sets) {
    const tally = [['زادت', lifts.filter((l) => l.by > 0).length], ['ثبتت', lifts.filter((l) => !l.by).length], ['نزلت', lifts.filter((l) => l.by < 0).length]].filter(([, n]) => n) as [string, number][]
    page.push(
      h(
        'section',
        { class: 'history' },
        h('h2', {}, 'أوزانك'),
        h('p', { class: 'soft' }, lifts.length ? `${tally.map(([word, n]) => `${word} في ${counted(n, 'تمرين', 'تمرينين', 'تمارين')}`).join('، ')}.` : 'كرر أي تمرين مرة ثانية هذا الشهر، ويطلع لك هنا كم تطورت فيه.'),
        lifts.length > 0 && h('ul', { class: 'list lifts' }, ...(allLifts ? lifts : lifts.slice(0, 5)).map((l) => liftRow(l.move, l))),
        !allLifts && lifts.length > 5 && h('button', { class: 'big plain', onclick: () => { allLifts = true; render() } }, `كل التمارين (${lifts.length})`),
      ),
    )
  }
  return page
}

/** أيام التمرين رقما وتقويما، ومعها عدد أيام الجدول من أول يوم سجل فيه. */
function attendance(month: string, days: string[]) {
  const start = monthDate(month)
  const length = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  const first = Object.values(state.log).flat().reduce((d, e) => (e.d < d ? e.d : d), '9999')
  const dates = Array.from({ length }, (_, i) => new Date(start.getFullYear(), start.getMonth(), i + 1, 12))
  const planned = dates.filter((date) => {
    const key = store.dateKey(date)
    return key >= first && (key < todayKey() || days.includes(key)) && DAYS[date.getDay()].slots.length
  }).length
  return h(
    'section',
    { class: 'attendance' },
    h('p', {}, h('b', { class: 'num' }, days.length), h('span', {}, days.length >= 3 && days.length <= 10 ? 'أيام تمرين' : 'يوم تمرين', planned >= days.length && h('span', {}, `من ${planned} في جدولك`))),
    h(
      'div',
      { class: 'calendar', role: 'img', 'aria-label': `أيام التمرين: ${days.map((d) => fullDate(store.fromKey(d))).join('، ')}` },
      ...[...'حنثرخجس'].map((letter) => h('span', { class: 'head' }, letter)),
      ...dates.map((date, i) => h('span', { class: ['num', days.includes(store.dateKey(date)) && 'on'].filter(Boolean).join(' '), style: i === 0 && `grid-column-start:${date.getDay() + 1}` }, i + 1)),
    ),
  )
}

function bodyReport(month: string, from?: store.Body, to?: store.Body) {
  const next = monthName(new Date(monthDate(month).getFullYear(), monthDate(month).getMonth() + 1, 1, 12))
  if (!from || !to) {
    const open = month >= reportMonth()
    return h(
      'section',
      { class: 'history' },
      h('h2', {}, 'جسمك'),
      h('p', { class: 'soft' }, !open ? 'ما فيه قياسين نقارن بينهم في هذا الشهر.' : from ? `عندك قياس ${shortDate(store.fromKey(from.d))}. قس أول ${next}، ويطلع لك هنا كم تغير عضلك ودهونك.` : 'أضف قياس إن بدي، وأول الشهر الجاي قياس ثاني، ويطلع لك هنا كم تغير عضلك ودهونك.'),
      open && h('button', { class: 'big plain', onclick: () => go('#body') }, icon('plus', 20), 'أضف قياس'),
    )
  }
  const fat: Metric = from.v.fm !== undefined && to.v.fm !== undefined ? 'fm' : 'f'
  const blocks = (['m', fat, 'w'] as Metric[]).flatMap((id) => {
    const [a, b] = [from.v[id], to.v[id]]
    if (a === undefined || b === undefined) return []
    const info = metric(id)
    const by = Math.round((b - a) * 100) / 100
    const name = id === 'm' ? 'العضلات' : id === 'w' ? 'الوزن' : 'الدهون'
    return [h('div', { class: info.good && Math.sign(by) === info.good ? 'win' : '' }, h('b', { class: 'num' }, `${by > 0 ? '+' : by < 0 ? '−' : ''}${amount(by)}`), h('span', {}, `${name} (${info.unit})`), h('span', { class: 'soft' }, 'من ', num(a), ' إلى ', num(b)))]
  })
  return h('section', { class: 'history' }, h('h2', {}, 'جسمك'), h('p', { class: 'soft' }, `من ${shortDate(store.fromKey(from.d))} إلى ${shortDate(store.fromKey(to.d))}.`), blocks.length ? h('div', { class: 'verdict' }, ...blocks) : h('p', { class: 'soft' }, 'القياسين ما فيهم أرقام مشتركة.'))
}

// ---------------------------------------------------------------- قياس إن بدي

function bodyPage(date?: string): Node[] {
  const old = date ? state.body.find((b) => b.d === date) : undefined
  const message = h('p', { class: 'message', role: 'alert' })
  const inputs = new Map<Metric, HTMLInputElement>()
  const day = h('input', { type: 'date', id: 'body-date', value: old?.d ?? todayKey(), max: todayKey() })
  const flag = new Map<Metric, HTMLElement>()
  const field = (m: Info) => {
    const input = h('input', { id: `body-${m.id}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', maxlength: 7, class: 'num', value: old?.v[m.id] ?? '', oninput: () => { input.removeAttribute('aria-invalid'); mark(m.id, false); message.textContent = '' } })
    const check = h('span', { class: 'check', hidden: true }, 'راجعه')
    inputs.set(m.id, input)
    flag.set(m.id, check)
    return h('div', { class: 'field' }, h('label', { for: input.id }, m.name, m.unit && h('span', {}, ` (${m.unit})`)), input, check)
  }
  const mark = (id: Metric, on: boolean) => {
    flag.get(id)!.hidden = !on
    inputs.get(id)!.parentElement!.classList.toggle('unsure', on)
  }
  // جدول الأجزاء: صف لكل جزء، وأعمدته حسب ما تطبعه الورقة.
  const cells = new Map<Cell, HTMLInputElement>()
  for (const { id, layer, part } of CELLS) {
    const input = h('input', { id: `part-${id}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', maxlength: 6, class: 'num', 'aria-label': `${layer.name} ${layer.unit}، ${part.name}`, value: old?.p?.[id] ?? '', oninput: () => { input.removeAttribute('aria-invalid'); input.classList.remove('unsure'); message.textContent = '' } })
    cells.set(id, input)
  }
  const table = h('div', { class: 'cells' })
  const fillTable = () => {
    const has = (layer: Layer) => PARTS.some((p) => cells.get(`${layer}-${p.id}`)!.value)
    const layers = LAYERS.filter((l) => (has('fp') ? ['m', 'fp'].includes(l.id) || has(l.id) : l.id !== 'fp'))
    table.style.setProperty('--columns', String(layers.length))
    table.replaceChildren(h('span', {}), ...layers.map((l) => h('span', { class: 'head' }, l.name, h('small', {}, l.unit))), ...PARTS.flatMap((p) => [h('span', { class: 'name' }, p.name), ...layers.map((l) => cells.get(`${l.id}-${p.id}`)!)]))
  }
  fillTable()
  const byPart = h('details', { class: 'more', open: Boolean(old?.p) }, h('summary', {}, 'تحليل الأجزاء'), table, h('p', { class: 'soft' }, 'الرقم المحدد بالأصفر راجعه مع ورقتك.'))
  const photo = h('div', { class: 'photo' })
  const pick = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', id: 'sheet', class: 'hidden-file', onchange: () => void readPhoto() })
  const showPhoto = () => {
    if (!sheet) {
      photo.replaceChildren(h('label', { for: 'sheet', class: 'drop' }, icon('plus', 30), h('b', {}, 'صوّر الورقة أو اخترها'), h('span', { class: 'soft' }, 'صورة أو PDF، عربي أو إنجليزي. ما تطلع من جوالك.')))
      return
    }
    const { reading, percent, failed } = sheet
    const n = reading ? Object.keys(reading.values).length + Object.keys(reading.parts).length : 0
    photo.replaceChildren(
      h('details', { class: 'preview' }, h('summary', {}, sheet.photo ? h('img', { src: sheet.photo, alt: 'ورقة الإن بدي' }) : h('span', { class: 'page' }), h('span', {}, h('b', {}, failed === 'locked' ? 'الملف مقفول بكلمة سر' : failed ? 'ما قدرت أقرأ الورقة' : !reading ? 'يقرأ الورقة' : n ? `قرأت ${counted(n, 'رقم', 'رقمين', 'أرقام')}` : 'ما لقيت أرقام'), h('span', { class: 'soft' }, failed === 'locked' ? 'افتحه بكلمة السر، وخذ له لقطة شاشة، ثم اخترها هنا.' : failed || (reading && !n) ? 'صوّرها من فوق بإضاءة واضحة، أو اكتب الأرقام تحت.' : !reading ? h('progress', { max: 100, value: percent }) : 'اضغط لتكبير الورقة، وراجع الأرقام قبل الحفظ.'))), sheet.photo && h('img', { src: sheet.photo, alt: '' })),
      h('label', { for: 'sheet', class: 'link' }, 'ورقة ثانية'),
    )
  }
  const readPhoto = async () => {
    const file = pick.files?.[0]
    pick.value = ''
    if (!file) return
    if (sheet) URL.revokeObjectURL(sheet.photo)
    const mine: Sheet = { photo: '', reading: null, percent: 0, failed: '' }
    sheet = mine
    showPhoto()
    try {
      const { scan } = await import('./scan.ts')
      const reading = await scan(file, (percent) => {
        mine.percent = percent
        const bar = photo.querySelector('progress')
        if (bar && sheet === mine) bar.value = percent
      }, (page) => {
        if (sheet !== mine) return
        URL.revokeObjectURL(mine.photo)
        mine.photo = URL.createObjectURL(page)
        showPhoto()
      })
      if (sheet !== mine) return
      mine.reading = reading
      for (const { id } of METRICS) {
        const value = reading.values[id]
        inputs.get(id)!.value = value === undefined ? '' : String(value)
        mark(id, reading.unsure.includes(id))
      }
      for (const [id, input] of cells) {
        input.value = String(reading.parts[id] ?? '')
        input.classList.toggle('unsure', reading.doubt.includes(id))
      }
      fillTable()
      if (Object.keys(reading.parts).length) byPart.open = true
      if (reading.date && reading.date <= todayKey()) day.value = reading.date
      if (METRICS.slice(3).some((m) => reading.values[m.id] !== undefined)) more.open = true
    } catch (error) {
      console.error(error)
      mine.failed = (error as Error).name === 'PasswordException' ? 'locked' : 'unreadable'
    }
    if (sheet === mine) showPhoto()
  }
  // نفتح «تقدمي» دائما، حتى لو جاء من تذكير الصفحة الأولى.
  const leave = () => (history.state?.from === 'progress' ? history.back() : go('#progress', true))
  const save = () => {
    const v: store.Body['v'] = {}
    const bad: Info[] = []
    for (const m of METRICS) {
      const input = inputs.get(m.id)!
      if (!input.value.trim()) continue
      const n = store.parseNumber(input.value)
      if (n === null || n < m.min || n > m.max) {
        input.setAttribute('aria-invalid', 'true')
        bad.push(m)
      } else v[m.id] = Math.round(n * 100) / 100
    }
    if (bad.length) {
      if (METRICS.indexOf(bad[0]) > 2) more.open = true
      inputs.get(bad[0].id)!.focus()
      message.textContent = `راجع ${bad[0].name}: الرقم لازم يكون بين ${bad[0].min} و${bad[0].max}.`
      return
    }
    const p: Parts = {}
    for (const { id, layer, part } of CELLS) {
      const input = cells.get(id)!
      if (!input.value.trim()) continue
      const n = store.parseNumber(input.value)
      if (n === null || n < layer.min || n > layer.max) {
        input.setAttribute('aria-invalid', 'true')
        byPart.open = true
        input.focus()
        message.textContent = `راجع ${layer.name} في ${part.name}: الرقم لازم يكون بين ${layer.min} و${layer.max}.`
        return
      }
      p[id] = Math.round(n * 100) / 100
    }
    if (!Object.keys(v).length) return void (message.textContent = 'صوّر الورقة، أو اكتب رقم واحد على الأقل.')
    if (!/^\d{4}-\d\d-\d\d$/.test(day.value) || day.value > todayKey()) return void (message.textContent = 'اختر تاريخ القياس، اليوم أو قبله.')
    const base = old && old.d !== day.value ? store.unmeasure(state, old.d) : state
    // قياس ثانٍ بنفس التاريخ يكمّل الأول، ولا يمسح أرقامه.
    const same = old ? undefined : state.body.find((b) => b.d === day.value)
    const all = store.joinParts(same?.p, p)
    if (!commit(store.measure(base, { d: day.value, v: { ...same?.v, ...v }, ...(Object.keys(all).length && { p: all }) }))) return
    toast('انحفظ القياس')
    leave()
  }
  const drop = () => {
    if (!old || !commit(store.unmeasure(state, old.d))) return
    toast('انحذف القياس')
    leave()
  }
  const more = h('details', { class: 'more', open: Boolean(old && METRICS.slice(3).some((m) => old.v[m.id] !== undefined)) }, h('summary', {}, 'باقي أرقام الورقة'), h('div', { class: 'grid' }, ...METRICS.slice(3).map(field)))
  const main = h('div', { class: 'grid main' }, ...METRICS.slice(0, 3).map(field))
  showPhoto()
  return [
    h('nav', { class: 'bar' }, h('button', { class: 'round', 'aria-label': 'رجوع', onclick: () => back('#progress') }, icon('back'))),
    h('header', { class: 'top' }, h('h1', {}, 'إن بدي')),
    pick,
    photo,
    h('section', { class: 'measure' }, main, more, byPart, h('div', { class: 'field date' }, h('label', { for: day.id }, 'تاريخ القياس'), day), message, h('button', { class: 'big', id: 'save-body', onclick: save }, 'احفظ القياس'), old && h('button', { class: 'big plain', onclick: drop }, 'احذف القياس'), h('p', { class: 'soft' }, 'قس كل مرة بنفس الظروف، مثل الصبح قبل الأكل، عشان تكون المقارنة عادلة.')),
  ]
}

// ---------------------------------------------------------------- النسخة الاحتياطية

function settingsPage(): Node[] {
  const total = store.count(state)
  const any = total + state.body.length
  const pick = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true, onchange: () => void restore(pick) })
  return [
    h('header', { class: 'top' }, h('h1', {}, 'نسختك'), h('p', { class: 'soft' }, any ? `عندك ${setsText(total)}${state.body.length ? ` و${counted(state.body.length, 'قياس', 'قياسين', 'قياسات')}` : ''}` : 'ما سجلت شيء إلى الآن')),
    h(
      'section',
      { class: 'card' },
      h('p', {}, 'سجلك محفوظ في هذا الجوال فقط. إذا حذفت أيقونة التطبيق انحذف معها، فاحفظ نسخة في تطبيق «الملفات» كل فترة.'),
      h('button', { class: 'big', onclick: () => void backup(), disabled: !any }, 'احفظ نسخة'),
      h('button', { class: 'big plain', onclick: () => pick.click() }, 'استرجع نسخة'),
      pick,
    ),
    h('section', { class: 'card' }, h('h2', {}, 'بدون نت'), offlineLine()),
    h('section', { class: 'card' }, h('h2', {}, 'النسخة ', num(VERSION)), h('p', { class: 'soft' }, 'التطبيق يحدّث نفسه لما تفتحه ومعك نت.')),
    h(
      'section',
      { class: 'card' },
      h('h2', {}, 'المصادر'),
      h('p', { class: 'soft' }, 'الحركات والمجسم من مشروع TalktoFit 3D Exercises، والأجهزة من gym3d، والعرض بمكتبة three.js، وقراءة الورقة بمحرك Tesseract ومكتبة PDF.js، والخط Alexandria.'),
      ...[
        ['talktofit-3d-exercises', 'رخصة TalktoFit 3D Exercises'],
        ['gym3d', 'رخصة gym3d'],
        ['three', 'رخصة three.js'],
        ['tesseract', 'رخصة Tesseract'],
        ['pdfjs', 'رخصة PDF.js'],
        ['alexandria', 'رخصة خط Alexandria'],
      ].map(([file, label]) => license(file, label)),
    ),
  ]
}

function license(file: string, label: string) {
  const text = h('p', { dir: 'ltr', class: 'soft legal' })
  const details = h('details', { ontoggle: async () => {
    if (!details.open || text.textContent) return
    text.textContent = await fetch(`licenses/${file}.txt`).then((r) => r.text()).catch(() => 'ما تحمّلت الرخصة.')
  } }, h('summary', {}, label), text)
  return details
}

async function backup() {
  const text = JSON.stringify(state)
  const name = `tamarini-${todayKey()}`
  const files = [new File([text], `${name}.json`, { type: 'application/json' }), new File([text], `${name}.txt`, { type: 'text/plain' })]
  const file = files.find((f) => navigator.canShare?.({ files: [f] }))
  try {
    if (file) {
      await navigator.share({ files: [file] })
      return
    }
  } catch (error) {
    if ((error as Error).name === 'AbortError') return
    console.error(error)
  }
  const url = URL.createObjectURL(files[0])
  h('a', { href: url, download: files[0].name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

async function restore(input: HTMLInputElement) {
  const file = input.files?.[0]
  if (!file) return
  try {
    const [sets, bodies] = [store.count(state), state.body.length]
    if (!commit(store.merge(state, store.parse(await file.text())))) return
    const [a, b] = [store.count(state) - sets, state.body.length - bodies]
    const parts = [a && setsText(a), b && counted(b, 'قياس', 'قياسين', 'قياسات')].filter(Boolean)
    toast(parts.length ? `رجعت ${parts.join(' و')}` : 'كل اللي في النسخة موجود عندك')
    render()
  } catch (error) {
    console.error(error)
    toast('هذا الملف مو نسخة من تماريني.', 4000)
  }
  input.value = ''
}

// ---------------------------------------------------------------- البداية

let shownDay = todayKey()

async function start() {
  document.body.append(rest.element)
  tabs.append(tabButton('', 'gym', 'تماريني'), tabButton('#progress', 'chart', 'تقدمي'), tabButton('#settings', 'box', 'نسختك'))
  try {
    state = store.load(localStorage)
  } catch (error) {
    console.error(error)
  }
  if (!state.week) commit({ ...state, week: { start: store.dateKey(store.weekStart(today())), type: 'machine' } })
  try {
    const last = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
    // جوالك يقفل التطبيق أحيانا بين الجولات: نرجع لنفس التمرين.
    if (!location.hash && last && Date.now() - last.at < 2 * 3600_000 && String(last.hash).includes('/')) {
      history.replaceState({}, '', String(last.hash).split('/')[0])
      history.pushState({ inside: true }, '', last.hash)
    }
  } catch {
    // نبدأ من اليوم.
  }
  render()
  app.classList.add('enter')
  addEventListener('popstate', enter)
  addEventListener('storage', (e) => {
    if (e.key !== store.KEY) return
    state = store.load(localStorage)
    render()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || shownDay === todayKey()) return
    shownDay = todayKey()
    if (place().page !== 'day') return
    history.replaceState(null, '', location.pathname)
    render()
  })
  let touched = false
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => (touched = true), { once: true, capture: true })
  void register(() => (touched ? offerUpdate() : location.reload())).then(() => installed() && startDownload())
  try {
    muscles = await (await fetch('data/moves.json')).json()
    if (place().page === 'slot') render()
  } catch (error) {
    console.error(error)
  }
}

void start()
