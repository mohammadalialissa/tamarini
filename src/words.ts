/** كلمة قرأها المحرك ومكانها في الصورة. */
export interface Word { text: string; x0: number; y0: number; x1: number; y1: number }

export const middle = (w: Word) => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2, h: w.y1 - w.y0 })

/** الأرقام العربية والفاصلة العربية إلى إنقليزية. */
export const latin = (text: string) =>
  text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[٫,،]/g, '.')

/** هل الكلمتان في نفس المكان تقريبا؟ */
export const covers = (a: Word, b: Word) => {
  const [x, y] = [Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)]
  return x > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && y > 0.4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)
}
