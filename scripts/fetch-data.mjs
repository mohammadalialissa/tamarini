// ينزّل ملفات الحركات المستخدمة في الجدول فقط، من نسخة ثابتة من المشروع الأصلي.
const COMMIT = '8fc05f3660be8f147a9da154aa6e653af374ee83'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { allMoves, DAYS } from '../src/plan.ts'

const BASE = `https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/${COMMIT}/data/`
const OUT = new URL('../data/', import.meta.url).pathname
const ids = [...new Set([...allMoves().map((m) => m.id), ...process.argv.slice(2)])]
const files = new Set()

async function get(path) {
  files.add(path)
  const file = OUT + path
  if (await stat(file).catch(() => null)) return readFile(file)
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(BASE + path)
      if (!response.ok) throw new Error(`${response.status} ${path}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, bytes)
      return bytes
    } catch (error) {
      if (attempt === 4) throw error
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
    }
  }
}

const seen = new Map()
const pair = (folder, name) => {
  const key = `${folder}/${name}`
  if (!seen.has(key)) seen.set(key, Promise.all([get(`${key}.json`), get(`${key}.bin`)]))
  return seen.get(key)
}

const catalog = JSON.parse(await (await fetch(BASE + 'catalog.json')).text())
await get('skins/male.jpg')
await Promise.all(
  ids.map(async (id) => {
    const clip = await get(`clips/${id}-male.bin`)
    const header = JSON.parse(clip.subarray(8, clip.readUInt32LE(4)).toString())
    const gear = [header.prop, header.stationary, ...(header.pieces ?? []).map((p) => p[0]), ...(header.rigid ?? [])]
    await Promise.all([pair('rigs', header.rig), ...gear.filter(Boolean).map((name) => pair('equipment', name))])
    console.log(id, '|', header.rig, '|', [...new Set(gear.filter(Boolean))].join(', '))
  }),
)
const moves = Object.fromEntries(
  ids.map((id) => {
    const found = catalog.find((e) => e.id === id)
    if (!found) throw new Error(`${id} is not in the catalog`)
    return [id, { muscles: found.muscles }]
  }),
)
await writeFile(OUT + 'moves.json', JSON.stringify(moves))
files.add('moves.json')
await writeFile(OUT + 'files.json', JSON.stringify([...files].sort()))
let size = 0
for (const f of files) size += (await stat(OUT + f)).size
console.log(`${DAYS.length} days, ${ids.length} moves, ${files.size} files, ${(size / 1e6).toFixed(1)} MB`)
