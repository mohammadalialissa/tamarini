import { h, s } from './dom.ts'

export interface Point {
  date: Date
  value: number
}

/** خط واحد عبر الزمن. الزمن من اليسار لليمين، حتى يُقرأ الصعود صعودا. */
export function lineChart(points: Point[], unit: string, label: string, day: (d: Date) => string) {
  const box = h('figure', { class: 'chart', tabindex: '0', role: 'group', 'aria-label': `${label}. الأسهم يمين ويسار تتنقل بين القياسات.` })
  const tip = h('p', { class: 'tip', role: 'status' })
  const draw = () => {
    const [W, H] = [box.clientWidth, 200]
    if (!W) return
    const pad = { t: 34, b: 30, l: 40, r: 18 }
    const values = points.map((p) => p.value)
    const [low, high] = [Math.min(...values), Math.max(...values)]
    const step = [0.5, 1, 2, 5, 10, 20, 50].find((n) => (high - low) / n <= 3) ?? 100
    const min = Math.floor((low - step * 0.2) / step) * step
    const max = Math.max(Math.ceil((high + step * 0.2) / step) * step, min + step * 2)
    const [t0, t1] = [points[0].date.getTime(), points.at(-1)!.date.getTime()]
    const x = (p: Point) => pad.l + (t1 === t0 ? 0.5 : (p.date.getTime() - t0) / (t1 - t0)) * (W - pad.l - pad.r)
    const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b)
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' })
    const text = (at: number, top: number, anchor: string, content: string, name = 'axis') => {
      const node = s('text', { x: at, y: top, 'text-anchor': anchor, class: name })
      // التاريخ عربي داخل رسم من اليسار لليمين.
      node.textContent = `\u2067${content}\u2069`
      svg.append(node)
    }
    for (let v = min; v <= max + 1e-9; v += step) {
      svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'grid' }))
      text(pad.l - 8, y(v) + 4, 'end', String(Math.round(v * 10) / 10))
    }
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p)} ${y(p.value)}`).join('')
    if (points.length > 1) svg.append(s('path', { d: `${path}L${x(points.at(-1)!)} ${y(min)}L${x(points[0])} ${y(min)}Z`, class: 'wash' }), s('path', { d: path, class: 'line' }))
    const cross = s('line', { y1: pad.t - 6, y2: H - pad.b, class: 'cross' })
    svg.append(cross, ...points.map((p) => s('circle', { cx: x(p), cy: y(p.value), r: 5, class: 'dot' })))
    text(points.length > 1 ? pad.l : x(points[0]), H - 8, points.length > 1 ? 'start' : 'middle', day(points[0].date))
    if (points.length > 1) text(W - pad.r, H - 8, 'end', day(points.at(-1)!.date))
    let at = points.length - 1
    const show = (i: number) => {
      at = Math.max(0, Math.min(points.length - 1, i))
      const p = points[at]
      cross.setAttribute('x1', String(x(p)))
      cross.setAttribute('x2', String(x(p)))
      svg.querySelectorAll('circle').forEach((c, j) => c.setAttribute('r', j === at ? '7' : '5'))
      tip.replaceChildren(h('b', {}, p.value), ` ${unit} `, h('span', {}, day(p.date)))
      const half = tip.offsetWidth / 2
      tip.style.left = `${Math.max(half, Math.min(W - half, x(p)))}px`
    }
    const near = (e: PointerEvent) => {
      const mouse = e.clientX - box.getBoundingClientRect().left
      show(points.reduce((b, p, i) => (Math.abs(x(p) - mouse) < Math.abs(x(points[b]) - mouse) ? i : b), 0))
    }
    svg.addEventListener('pointerdown', near as EventListener)
    svg.addEventListener('pointermove', near as EventListener)
    box.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      show(at + (e.key === 'ArrowRight' ? 1 : -1))
    }
    box.replaceChildren(svg, tip)
    show(at)
  }
  let width = 0
  new ResizeObserver(() => {
    if (box.clientWidth === width) return
    width = box.clientWidth
    draw()
  }).observe(box)
  return box
}
