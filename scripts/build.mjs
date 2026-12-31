import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

process.chdir(new URL('..', import.meta.url).pathname)
const hash = async (paths) => {
  const sum = createHash('sha256')
  for (const path of [...paths].sort()) sum.update(path).update(await readFile(path))
  return sum.digest('hex').slice(0, 10)
}
const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`)

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const wanted = JSON.parse(await readFile('data/files.json', 'utf8'))
const reader = await files('ocr')
const DATA_CACHE = `tamarini-data-${await hash([...wanted.map((f) => `data/${f}`), ...reader])}`

await rm('dist', { recursive: true, force: true })
await mkdir('dist')
await cp('static', 'dist', { recursive: true })
await cp('licenses', 'dist/licenses', { recursive: true })
await cp('ocr', 'dist/data/ocr', { recursive: true })
await Promise.all([...wanted, 'files.json'].map((f) => cp(`data/${f}`, `dist/data/${f}`)))
// قائمة التنزيل للعمل بدون نت، وبصمة كل ملف حتى لا ينزّل التحديث إلا الجديد.
const list = await Promise.all([...wanted, ...reader].map(async (f) => [f, await hash([`dist/data/${f}`])]))
await writeFile('dist/data/files.json', JSON.stringify(Object.fromEntries(list)))

const options = { bundle: true, minify: true, format: 'esm', target: 'safari16.4', legalComments: 'none' }
await build({ ...options, entryPoints: { app: 'src/app.ts' }, outdir: 'dist', splitting: true, chunkNames: 'js/[name]-[hash]', define: { DATA_CACHE: JSON.stringify(DATA_CACHE), VERSION: JSON.stringify(version.split('.')[0]) } })

const shell = (await files('dist')).filter((f) => !f.startsWith('dist/data/'))
const define = {
  DATA_CACHE: JSON.stringify(DATA_CACHE),
  SHELL_CACHE: JSON.stringify(`tamarini-shell-${await hash(shell)}`),
  SHELL: JSON.stringify(['./', ...shell.map((f) => f.slice(5)).filter((f) => f !== 'index.html')]),
}
await build({ ...options, format: 'iife', entryPoints: ['src/sw.ts'], outfile: 'dist/sw.js', define })
console.log(shell.join('\n'), '\n', DATA_CACHE)
