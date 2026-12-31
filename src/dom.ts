type Child = Node | string | number | false | null | undefined
type Props = Record<string, unknown>

/** عنصر بخصائصه وأبنائه. النصوص تدخل كنص دائما، لا كوسوم. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value as EventListener)
    else element.setAttribute(key, value === true ? '' : String(value))
  }
  element.append(...children.filter((c): c is Node | string | number => c !== false && c != null).map((c) => (c instanceof Node ? c : String(c))))
  return element
}

export function s(tag: string, props: Record<string, string | number>, ...children: Node[]) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(props)) element.setAttribute(key, String(value))
  element.append(...children)
  return element
}

const ICONS = {
  back: 'M9 5l7 7-7 7',
  next: 'M15 5l-7 7 7 7',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  up: 'M12 19V6M6 11.5L12 5.5l6 6',
  down: 'M12 5v13M6 12.5l6 6 6-6',
  slow: 'M12 7v5l3.5 2M12 3a9 9 0 1 0 9 9',
  gym: 'M7 7v10M17 7v10M3.5 9.5v5M20.5 9.5v5M7 12h10',
  chart: 'M4 18l5.5-6 4 3.5L20 7M15 7h5v5',
  close: 'M6 6l12 12M18 6L6 18',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  box: 'M4 8h16v11H4zM3 4.5h18V8H3zM10 12h4',
}

export function icon(name: keyof typeof ICONS, size = 24) {
  return s('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }))
}
