// يرسم static/img من الحركات. يحتاج Playwright. شغّله بعد تغيير الجدول.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { allMoves } from '../src/plan.ts'
const { chromium } = createRequire(import.meta.url)('playwright')

process.chdir(new URL('..', import.meta.url).pathname)
const { outputFiles } = await build({ entryPoints: ['scripts/images.ts'], bundle: true, format: 'esm', write: false })
const server = createServer(async (request, response) => {
  if (request.url === '/') return response.setHeader('content-type', 'text/html').end('<body><canvas></canvas><script type="module" src="/images.js"></script>')
  if (request.url === '/images.js') return response.setHeader('content-type', 'text/javascript').end(outputFiles[0].contents)
  const file = /^\/data\/[\w./-]+$/.test(request.url) && !request.url.includes('..') && (await readFile(`.${request.url}`).catch(() => null))
  if (file) response.end(file)
  else response.writeHead(404).end()
}).listen(0)
const moves = JSON.parse(await readFile('data/moves.json', 'utf8'))
const all = [
  ['day-sun', { id: 'barbell-romanian-deadlift', keep: [0, 1], from: [-0.72, 0.1, -0.8], target: [0, 0.98, 0], height: 1.85, at: 0.5 }],
  ['day-mon', { id: 'machine-pec-fly', keep: [0], from: [0.28, 0.04, 1], target: [0, 1.04, 0.1], height: 0.98, at: 0.5 }],
  ['day-wed', { id: 'lat-pulldown', keep: [0, 12], from: [0.22, 0.06, -1], target: [0, 1.36, -0.15], height: 1.3, at: 0 }],
  ['day-thu', { id: 'dumbbell-seated-overhead-tricep-extension', keep: [0, 1], from: [0.2, 0.04, 1], target: [0, 1.17, -0.05], height: 0.93, at: 0 }],
  ['day-off', { id: 'dumbbell-lateral-raise', keep: [0], from: [0.35, 0.05, 1], target: [0, 1.3, 0], height: 1.15, at: 0, shares: [] }],
  ['body', { id: 'dumbbell-lateral-raise', keep: [0], from: [0, 0, 1], target: [0, 0.98, 0], height: 1.98, at: 0.17, shares: [], w: 560, h: 1050 }],
].map(([name, shot]) => [name, { w: 860, h: 940, shares: moves[shot.id].muscles.map((m) => m.share), ...shot }])
// الواقف يحتاج مسافة أبعد حتى لا ينقص رأسه.
const FAR = ['dumbbell-shrug', 'captains-chair-knee-raise', 'pull-ups', 'hanging-knee-raises', 'dumbbell-curl', 'ez-bar-curl']
for (const { id } of allMoves()) all.push([id, { id, w: 300, h: 300, at: 0.5, zoom: FAR.includes(id) ? 1 : 0.8, shares: moves[id].muscles.map((m) => m.share) }])
const only = process.argv.slice(2)
const jobs = all.filter(([name]) => !only.length || only.includes(name))

await mkdir('static/img', { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
await Promise.all(
  [0, 1, 2].map(async () => {
    const page = await browser.newPage()
    await page.goto(`http://localhost:${server.address().port}/`)
    await page.waitForFunction(() => window.ready)
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const urls = job[0] === 'body' ? await page.evaluate((shot) => window.bodyParts(shot), job[1]) : { [job[0]]: await page.evaluate((shot) => window.shot(shot), job[1]) }
      for (const [name, url] of Object.entries(urls)) await writeFile(`static/img/${name}.webp`, Buffer.from(url.split(',')[1], 'base64'))
    }
  }),
)
await browser.close()
server.close()
