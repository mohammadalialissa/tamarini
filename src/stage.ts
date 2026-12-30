import { h, icon } from './dom.ts'
import type { ExercisePlayer } from './player/index'

const FIRE = 0xff5a1f

/** المجسم وأزراره. لوحة رسم واحدة تنتقل بين التمارين، لأن سفاري يحدد عددها. */
export class Stage {
  readonly element: HTMLElement
  private canvas = h('canvas')
  private player: ExercisePlayer | null = null
  private readonly message = h('p')
  private readonly playButton = h('button', { onclick: () => this.toggle() })
  private readonly slowButton = h('button', { onclick: () => this.slow(), 'aria-label': 'حركة بطيئة' }, icon('slow'))
  private want = ''
  private shown = ''
  private stopped = false

  constructor(private readonly onMuscle: (index: number) => void) {
    this.element = h('div', { class: 'stage' }, this.canvas, this.message, h('div', { class: 'play' }, this.playButton, this.slowButton))
    this.buttons()
    document.addEventListener('visibilitychange', () => {
      // سفاري قد يسحب الذاكرة الرسومية من تطبيق في الخلفية.
      if (!document.hidden && this.want && this.lost()) void this.show(this.want, this.label, this.shares)
    })
  }

  private label = ''
  private shares: number[] = []

  async show(id: string, label: string, shares: number[]) {
    this.want = id
    this.label = label
    this.shares = shares
    this.canvas.setAttribute('role', 'img')
    this.canvas.setAttribute('aria-label', `مجسم ثلاثي الأبعاد: ${label}`)
    if (this.lost()) this.reset()
    if (this.player && this.shown === id) {
      this.player.select(0)
      if (!this.stopped) this.player.play()
      return
    }
    this.shown = ''
    this.canvas.style.visibility = 'hidden'
    this.message.replaceChildren('يحمّل الحركة…')
    this.message.hidden = false
    try {
      if (!this.player) {
        const { ExercisePlayer } = await import('./player/index')
        this.player ??= new ExercisePlayer(this.canvas, { data: 'data', accent: FIRE, onMuscle: (i) => this.onMuscle(i) })
      }
      if (this.want !== id) return
      if (!(await this.player.load(id, 'male', shares)) || this.want !== id) return
      this.shown = id
      this.stopped = false
      this.player.play()
      this.canvas.style.visibility = ''
      this.message.hidden = true
      this.buttons()
    } catch (error) {
      if (this.want !== id || (error as Error).name === 'AbortError') return
      console.error(error)
      const text = this.player ? 'ما تحمّلت الحركة. تأكد من النت.' : 'ما قدر جوالك يعرض المجسم. التسجيل شغال عادي.'
      this.message.replaceChildren(text, h('button', { onclick: () => void this.show(id, label, shares) }, 'حاول مرة ثانية'))
    }
  }

  select(muscle: number) {
    this.player?.select(muscle)
  }

  hide() {
    this.want = ''
    this.player?.pause()
  }

  private lost() {
    return Boolean(this.player) && (this.canvas.getContext('webgl2')?.isContextLost() ?? true)
  }

  private reset() {
    this.player?.dispose()
    this.player = null
    this.shown = ''
    const fresh = h('canvas')
    this.canvas.replaceWith(fresh)
    this.canvas = fresh
    this.canvas.setAttribute('role', 'img')
    this.canvas.setAttribute('aria-label', `مجسم ثلاثي الأبعاد: ${this.label}`)
  }

  private toggle() {
    if (!this.player) return
    this.stopped = this.player.playing
    if (this.stopped) this.player.pause()
    else this.player.play()
    this.buttons()
  }

  private slow() {
    if (!this.player) return
    this.player.speed = this.player.speed === 1 ? 0.4 : 1
    this.buttons()
  }

  private buttons() {
    this.playButton.replaceChildren(icon(this.stopped ? 'play' : 'pause'))
    this.playButton.setAttribute('aria-label', this.stopped ? 'شغّل الحركة' : 'أوقف الحركة')
    this.slowButton.setAttribute('aria-pressed', String(Boolean(this.player && this.player.speed !== 1)))
  }
}
