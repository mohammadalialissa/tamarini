import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DAYS, MUSCLES, allMoves, alternates, movesOf } from '../src/plan.ts'
import { joinPieces, readSheet } from '../src/inbody.ts'
import * as store from '../src/store.ts'

const data = new URL('../data/', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, data))
const at = (y: number, m: number, d: number, h = 18, min = 0) => new Date(y, m - 1, d, h, min)

test('the plan has the days the user wrote, Sunday first', () => {
  assert.deepEqual(DAYS.map((d) => [d.name, d.slots.length]), [
    ['الأحد', 8], ['الاثنين', 5], ['الثلاثاء', 0], ['الأربعاء', 6], ['الخميس', 8], ['الجمعة', 0], ['السبت', 0],
  ])
  assert.deepEqual(DAYS.filter(alternates).map((d) => d.id), ['mon', 'thu'])
  const ids = DAYS.flatMap((d) => d.slots.map((s) => s.id))
  assert.equal(new Set(ids).size, ids.length)
  for (const day of DAYS) for (const slot of day.slots) for (const w of ['machine', 'free'] as const) assert.ok(movesOf(slot, w).length)
})

test('every move has its clip, body, gear and translated muscles', () => {
  const moves = JSON.parse(read('moves.json').toString())
  const files = new Set(JSON.parse(read('files.json').toString()))
  for (const f of files) assert.ok(existsSync(new URL(f as string, data)), String(f))
  for (const { id } of allMoves()) {
    assert.ok(moves[id].muscles.length, id)
    for (const m of moves[id].muscles) assert.ok(MUSCLES[m.name], m.name)
    const clip = read(`clips/${id}-male.bin`)
    const h = JSON.parse(clip.subarray(8, clip.readUInt32LE(4)).toString())
    const gear = [h.prop, h.stationary, ...(h.pieces ?? []).map((p: unknown[]) => p[0]), ...(h.rigid ?? [])].filter(Boolean)
    for (const f of [`rigs/${h.rig}`, ...gear.map((g) => `equipment/${g}`)]) {
      assert.ok(files.has(`${f}.json`) && files.has(`${f}.bin`), `${id} needs ${f}`)
    }
  }
})

test('weeks alternate every Sunday, across New Year', () => {
  const s = { ...store.empty(), week: { start: '2026-12-27', type: 'machine' as const } }
  assert.equal(store.weekType(s, at(2026, 12, 27)), 'machine')
  assert.equal(store.weekType(s, at(2027, 1, 2)), 'machine')
  assert.equal(store.weekType(s, at(2027, 1, 3)), 'free')
  assert.equal(store.weekType(s, at(2027, 1, 10)), 'machine')
  assert.equal(store.weekType(s, at(2026, 12, 26)), 'free')
  let type = store.weekType(s, at(2026, 12, 27))
  for (let i = 1; i < 120; i++) {
    const next = store.weekType(s, at(2026, 12, 27 + 7 * i))
    assert.notEqual(next, type)
    type = next
  }
})

test('a workout after midnight belongs to the day before, until 4', () => {
  assert.equal(store.dateKey(store.trainingDay(at(2027, 1, 1, 1, 30))), '2026-12-31')
  assert.equal(store.dateKey(store.trainingDay(at(2027, 1, 1, 4))), '2027-01-01')
  assert.equal(store.dateKey(store.trainingDay(at(2026, 12, 31, 23, 59))), '2026-12-31')
})

test('numbers from an Arabic or an English keyboard', () => {
  assert.equal(store.parseWeight('٦٢٫٥'), 62.5)
  assert.equal(store.parseWeight('62,5'), 62.5)
  assert.equal(store.parseWeight(' 60 '), 60)
  assert.equal(store.parseWeight(''), 0)
  for (const bad of ['abc', '-5', '1.2.3', '1001', '.']) assert.equal(store.parseWeight(bad), null, bad)
  assert.equal(store.parseReps('١٢'), 12)
  for (const bad of ['', '0', '8.5', '1000', 'x']) assert.equal(store.parseReps(bad), null, bad)
})

test('add, change, remove and group sets', () => {
  let s = store.empty()
  s = store.add(s, 'a', 60, 10, at(2026, 12, 27))
  s = store.add(s, 'a', 60, 10, at(2026, 12, 27))
  s = store.add(s, 'a', 65, 6, at(2027, 1, 3))
  assert.equal(new Set(s.log.a.map((e) => e.t)).size, 3)
  assert.deepEqual(store.sessions(s, 'a').map((x) => [x.d, x.sets.length]), [['2027-01-03', 1], ['2026-12-27', 2]])
  s = store.update(s, 'a', s.log.a[1].t, 62.5, 9)
  assert.deepEqual([store.best(s.log.a.slice(0, 2)).w, s.log.a[1].r], [62.5, 9])
  s = store.remove(s, 'a', s.log.a[0].t)
  assert.equal(store.count(s), 2)
})

test('save, load, back up and restore', () => {
  const map = new Map<string, string>()
  const box = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
  assert.deepEqual(store.load(box), store.empty())
  const s = store.add({ ...store.empty(), week: { start: '2026-12-27', type: 'free' as const }, tools: { x: 'y' } }, 'a', 20, 12)
  store.save(box, s)
  assert.deepEqual(store.load(box), s)
  assert.deepEqual(store.merge(s, store.parse(JSON.stringify(s))), s)
  const newer = store.add(s, 'a', 25, 8, at(2030, 1, 1))
  assert.equal(store.count(store.merge(newer, s)), 2)
  assert.equal(store.count(store.merge(store.empty(), newer)), 2)
  for (const bad of ['{}', '[]', '{"v":1,"log":{"a":[{"t":1}]}}', 'x']) assert.throws(() => store.parse(bad))
  map.set(store.KEY, '{broken')
  assert.deepEqual(store.load(box), store.empty())
  assert.ok([...map].some(([k, v]) => k.startsWith('tamarini-damaged-') && v === '{broken'))
})

test('InBody: one measurement a date, progress, and the monthly reminder', () => {
  let s = store.empty()
  assert.equal(store.measureDue(s, at(2027, 1, 1)), true)
  assert.equal(store.measureDue(s, at(2027, 1, 11)), false)
  s = store.measure(s, { d: '2027-01-02', v: { w: 80, m: 35, f: 20 } })
  assert.equal(store.measureDue(s, at(2027, 1, 3)), false)
  assert.equal(store.measureDue(s, at(2027, 2, 1)), true)
  assert.equal(store.latest(s, 'm')!.sinceLast, null)
  s = store.measure(s, { d: '2027-02-01', v: { w: 80.4, m: 36.05 } })
  s = store.measure(s, { d: '2027-03-01', v: { w: 80, m: 36.4 } })
  assert.deepEqual(store.latest(s, 'm')!.sinceFirst, { by: 1.4, percent: 4 })
  assert.deepEqual(store.latest(s, 'w')!.sinceLast, { by: -0.4, percent: -0.5 })
  assert.equal(store.latest(s, 'f')!.d, '2027-01-02')
  assert.equal(store.latest(s, 'bmi'), null)
  s = store.measure(s, { d: '2027-01-02', v: { w: 79, m: 35, f: 20 } })
  assert.deepEqual(s.body.map((b) => b.v.w), [79, 80.4, 80])
  assert.deepEqual(store.parse(JSON.stringify(s)).body, s.body)
  assert.deepEqual(store.merge(store.empty(), s).body, s.body)
  assert.equal(store.unmeasure(s, '2027-01-02').body.length, 2)
  assert.deepEqual(store.parse('{"v":1,"log":{}}').body, []) // سجل قديم بدون قياسات
  assert.throws(() => store.parse('{"v":1,"log":{},"body":[{"d":"2027-01-01","v":{"w":-4}}]}'))
})

test('growth compares the first and the latest workout', () => {
  let s = store.add(store.empty(), 'a', 40, 10, at(2027, 1, 3))
  assert.equal(store.growth(s, 'a'), null)
  s = store.add(store.add(s, 'a', 50, 8, at(2027, 1, 10)), 'a', 47.5, 12, at(2027, 1, 10))
  assert.deepEqual([store.growth(s, 'a')!.by, store.growth(s, 'a')!.percent], [10, 25])
  assert.equal(store.volume(s.log.a), 400 + 400 + 570)
})

test('reads InBody numbers past the scale, the normal range, the target and the history', () => {
  const line = (y: number, x: number, text: string) => text.split(' ').map((t, i) => ({ text: t, x0: x + i * 60, x1: x + i * 60 + 50, y0: y, y1: y + 14 }))
  const page = [
    line(10, 10, 'Test Date 15.12.2026 10:32'),
    line(60, 10, 'Total Body Water (L) 42.1 (36.1~44.1)'), line(90, 10, 'Protein (kg) 11.4 (9.7~11.9)'), line(120, 10, 'Minerals (kg) 3.89 (3.34~4.08)'),
    line(150, 10, 'Body Fat Mass (kg) 14.7 (7.7~15.4)'), line(180, 10, 'Weight (kg) 72.1 (54.5~73.7)'),
    line(300, 10, 'Weight (kg) 55 70 85 100 115 130'), line(330, 10, 'SMM (kg) 70 80 90 100 110 32.4'), line(420, 10, 'BMI 10.0 15.0 18.5 21.0 25.0 23.5'),
    line(450, 10, 'PBF (%) 0.0 5.0 10.0 15.0 20.0 20.4'),
    line(60, 800, 'InBody Score'), line(90, 800, '74/100 Points'), line(180, 800, 'Target Weight 69.9 kg'), line(300, 800, 'Visceral Fat Level'), line(330, 800, 'Level 6'),
    line(420, 800, 'Basal Metabolic Rate 1610 kcal'), line(450, 800, 'Waist-Hip'), line(600, 10, 'Weight (kg) 75.3 74.0 72.1'), line(630, 10, 'SMM (kg) 31.9 32.1 32.4'), line(660, 10, 'PBF (%) 23.1 21.8 20.4'),
  ].flat()
  const { values, unsure, date } = readSheet(page)
  assert.deepEqual(values, { w: 72.1, m: 32.4, f: 20.4, fm: 14.7, ffm: 57.4, score: 74, vf: 6, bmr: 1610, bmi: 23.5, water: 42.1, protein: 11.4, mineral: 3.89 })
  assert.deepEqual(unsure, ['ffm', 'vf', 'bmi'])
  assert.equal(date, '2026-12-15')
})

test('reads an Arabic sheet laid out left to right, even where a name is unreadable', () => {
  const line = (y: number, x: number, text: string) => text.split(' ').map((t, i) => ({ text: t, x0: x + i * 60, x1: x + i * 60 + 50, y0: y, y1: y + 14 }))
  const page = [
    line(10, 10, 'xx 176cm 15.12.2026'),
    line(60, 10, '(لتر) الجسم ماء إجمالي 45.0 (36.1~44.1)'), line(90, 10, 'xx xx 12.2 (9.7~11.9)'), line(120, 10, '(كجم) المعادن 4.21 (3.34~4.08)'),
    line(150, 10, 'xx xx xx 18.2 (7.7~15.4)'), line(180, 10, '(كجم) الوزن 79.6 (54.5~73.7)'),
    line(300, 10, 'SMM 70 80 90 100 110 34.7'), line(420, 10, 'xx 10.0 15.0 18.5 22.0 25.0 25.7'), line(450, 10, 'xx 0.0 5.0 10.0 15.0 20.0 22.9'),
    line(600, 10, '(كجم) الوزن 82.1 80.9 79.6'), line(630, 10, 'SMM 33.8 34.2 34.7'), line(660, 10, 'xx xx 25.6 24.3 22.9'),
    line(420, 800, 'xx xx 1696 kcal'), line(450, 800, 'xx xx 61.4'),
  ].flat()
  const { values, unsure } = readSheet(page)
  assert.deepEqual(values, { w: 79.6, m: 34.7, f: 22.9, fm: 18.2, ffm: 61.4, bmr: 1696, bmi: 25.7, water: 45, protein: 12.2, mineral: 4.21 })
  assert.deepEqual(unsure, ['bmi', 'water', 'protein', 'mineral'])
})

test('joins letters that a PDF stores one by one, Arabic from right to left', () => {
  const at = (text: string, x0: number, x1: number) => ({ text, x0, x1, y0: 0, y1: 14 })
  const letters = [at('49', 0, 16), at('.3', 16, 28), at('ن', 60, 66), at('ز', 66, 72), at('و', 72, 80), at('ل', 80, 84), at('ا', 84, 88), at('ه', 95, 100), at('ذ', 100, 106)]
  assert.deepEqual(joinPieces(letters).map((w) => w.text), ['49.3', 'الوزن', 'ذه'])
})
