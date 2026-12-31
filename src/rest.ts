import { h, icon } from './dom.ts'
import { MAX_REST } from './store.ts'

const KEY = 'tamarini-rest'
const STEP = 15
/** بعد هذا الوقت من نهاية الراحة يختفي التنبيه. */
const LINGER = 25_000

interface Running {
  slot: string
  hash: string
  title: string
  /** وقت النهاية. نحفظ الوقت لا العد، فيبقى صحيحا بعد الرجوع للتطبيق. */
  end: number
  seconds: number
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** مؤقت الراحة: شريط ثابت فوق كل الصفحات، يبدأ مع حفظ الجولة. */
export class Rest {
  readonly element: HTMLElement
  private running: Running | null = null
  private timer = 0
  private rang = false
  private sound: AudioContext | null = null
  private lock: WakeLockSentinel | null = null
  private readonly bar = h('i')
  private readonly digits = h('b', { class: 'num' })
  private readonly label = h('span', { role: 'status' })

  constructor(
    private readonly open: (hash: string) => void,
    private readonly keep: (slot: string, seconds: number) => void,
  ) {
    this.element = h(
      'div',
      { id: 'rest', hidden: true, role: 'group', 'aria-label': 'مؤقت الراحة' },
      this.bar,
      h('button', { class: 'left', onclick: () => this.running && this.open(this.running.hash) }, this.digits, this.label),
      h('button', { class: 'nudge', 'aria-label': `نقّص الراحة ${STEP} ثانية`, onclick: () => this.nudge(-STEP) }, h('span', { class: 'num' }, `−${STEP}`)),
      h('button', { class: 'nudge', 'aria-label': `زد الراحة ${STEP} ثانية`, onclick: () => this.nudge(STEP) }, h('span', { class: 'num' }, `+${STEP}`)),
      h('button', { class: 'nudge', 'aria-label': 'أنهِ الراحة', onclick: () => this.stop() }, icon('close', 22)),
    )
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !this.running) return
      this.tick()
      void this.awake()
    })
    try {
      const saved: Running | null = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      if (saved && Date.now() - saved.end < LINGER && saved.end - Date.now() <= MAX_REST * 1000) this.run(saved)
    } catch {
      // المؤقت تسهيل فقط.
    }
  }

  /** يُستدعى من ضغطة الحفظ، لأن سفاري لا يسمح بالصوت إلا بعد لمسة. */
  start(slot: string, hash: string, title: string, seconds: number) {
    try {
      // الصوت يمشي فوق أغاني المستخدم ولا يوقفها.
      const session = (navigator as { audioSession?: { type: string } }).audioSession
      if (session) session.type = 'ambient'
      this.sound ??= new AudioContext()
      void this.sound.resume()
    } catch {
      this.sound = null
    }
    this.run({ slot, hash, title, seconds, end: Date.now() + seconds * 1000 })
  }

  stop() {
    this.running = null
    clearInterval(this.timer)
    this.element.hidden = true
    delete document.body.dataset.rest
    void this.lock?.release().catch(() => {})
    this.lock = null
    void this.sound?.suspend().catch(() => {})
    this.save()
  }

  private run(running: Running) {
    this.running = running
    this.rang = running.end <= Date.now()
    this.element.hidden = false
    document.body.dataset.rest = ''
    this.label.textContent = 'راحة'
    clearInterval(this.timer)
    this.timer = window.setInterval(() => this.tick(), 200)
    this.save()
    this.tick()
    void this.awake()
  }

  private nudge(by: number) {
    if (!this.running) return
    const seconds = Math.min(MAX_REST, Math.max(STEP, this.running.seconds + by))
    this.keep(this.running.slot, seconds)
    // بعد النهاية: الزيادة راحة إضافية من الآن.
    const end = this.running.end < Date.now() ? Date.now() + by * 1000 : this.running.end + (seconds - this.running.seconds) * 1000
    if (this.running.end < Date.now() && by < 0) return this.stop()
    this.run({ ...this.running, seconds, end })
  }

  private tick() {
    if (!this.running) return
    const left = this.running.end - Date.now()
    if (left < -LINGER) return this.stop()
    this.element.classList.toggle('done', left <= 0)
    this.digits.textContent = left > 0 ? clock(Math.ceil(left / 1000)) : this.running.title
    this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left / (this.running.seconds * 1000)))})`
    if (left > 0) return
    this.label.textContent = 'خلصت الراحة'
    if (this.rang) return
    this.rang = true
    // رجع للتطبيق بعد ما خلصت من زمان: يكفي ما يشوفه.
    if (left > -2000) this.ring()
    void this.lock?.release().catch(() => {})
    this.lock = null
  }

  private ring() {
    navigator.vibrate?.([200, 100, 200])
    const sound = this.sound
    if (sound?.state !== 'running') return
    for (const [at, pitch] of [[0, 660], [0.18, 880], [0.36, 1175]]) {
      const [tone, gain] = [sound.createOscillator(), sound.createGain()]
      tone.frequency.value = pitch
      const start = sound.currentTime + at
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3)
      tone.connect(gain).connect(sound.destination)
      tone.start(start)
      tone.stop(start + 0.32)
    }
  }

  /** الشاشة تبقى مضاءة أثناء الراحة، حتى لا ينقفل الجوال ويوقف المؤقت. */
  private async awake() {
    if (this.lock?.released) this.lock = null
    if (this.lock) return
    if (!this.running || this.running.end <= Date.now() || document.hidden) return
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (this.running && !this.lock) this.lock = lock
      else void lock.release()
    } catch {
      // غير مدعوم أو البطارية ضعيفة.
    }
  }

  private save() {
    try {
      if (this.running) localStorage.setItem(KEY, JSON.stringify(this.running))
      else localStorage.removeItem(KEY)
    } catch {
      // المؤقت تسهيل فقط.
    }
  }
}
