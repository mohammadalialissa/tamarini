// يرسم أيقونة التطبيق من صورة المجسم. يحتاج Playwright.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
const { chromium } = createRequire(import.meta.url)('playwright')
const file = (path) => new URL(`../static/${path}`, import.meta.url)
const figure = (await readFile(file('img/day-off.webp'))).toString('base64')
const browser = await chromium.launch()
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>
    body{margin:0;height:100vh;overflow:hidden;background:radial-gradient(circle at 50% 30%,#ff7a3d,#ff5a1f 45%,#d93a06)}
    img{position:absolute;left:50%;top:7%;width:150%;transform:translateX(-50%);filter:contrast(1.18) drop-shadow(0 0 ${size / 24}px rgb(90 20 0/.55))}
  </style><img src="data:image/webp;base64,${figure}">`)
  await page.locator('img').evaluate((img) => img.decode())
  await page.screenshot({ path: file(`icon-${size}.png`).pathname })
}
await browser.close()
