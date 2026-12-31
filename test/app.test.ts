import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DAYS, MUSCLES, SWAPS, allMoves, alternates, everyMove, movesOf, swapsOf } from '../src/plan.ts'
import { buildOf, heightOf, levelOf } from '../src/build.ts'
import { joinPieces, readSheet } from '../src/inbody.ts'
import { readFigures } from '../src/segments.ts'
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

test('a busy machine has another move for the same muscle, and no move is in two exercises of one day', () => {
  const moves = JSON.parse(read('moves.json').toString())
  const slots = DAYS.flatMap((d) => d.slots)
  for (const id of Object.keys(SWAPS)) assert.ok(slots.some((s) => s.id === id), id)
  for (const day of DAYS) {
    const ids = day.slots.flatMap((s) => everyMove(s).map((m) => m.id))
    assert.equal(new Set(ids).size, ids.length, day.id)
    for (const slot of day.slots) {
      for (const week of ['machine', 'free'] as const) {
        assert.ok(swapsOf(slot, week).length, `${slot.id} ${week}`)
        assert.ok(!swapsOf(slot, week).some((m) => movesOf(slot, week).includes(m)))
      }
      // أهم عضلة في التمرين لازم تكون شغالة بقوة في كل بديل.
      const main = slot.id === 'glutes' ? 'Glutes' : moves[everyMove(slot)[0].id].muscles[0].name
      for (const { id } of everyMove(slot)) assert.ok(moves[id].muscles.some((m: { name: string; share: number }) => m.name === main && m.share >= 0.9), `${id}: ${main}`)
    }
  }
})

test('the next weight goes up only when every heavy set reached the target', () => {
  const sets = (...x: [number, number][]) => x.map(([w, r], t) => ({ t, d: '2027-01-03', w, r }))
  const next = (target: number, ...x: [number, number][]) => { const a = store.advise(sets(...x), target); return [a.up, a.w, a.r] }
  assert.deepEqual(next(12, [60, 12], [60, 13], [60, 12]), [true, 62.5, 12])
  assert.deepEqual(next(12, [60, 12], [60, 12], [60, 11]), [false, 60, 12])
  assert.deepEqual(next(10, [60, 12], [60, 12], [60, 11]), [true, 62.5, 10])
  assert.deepEqual(next(12, [40, 8], [60, 12]), [true, 62.5, 12]) // إحماء أخف
  assert.deepEqual(next(12, [60, 12], [70, 8]), [false, 70, 12])
  assert.deepEqual(next(12, [8, 12]), [true, 9, 12])
  assert.deepEqual(next(12, [140, 12]), [true, 145, 12])
  assert.deepEqual(next(15, [0, 15], [0, 17]), [true, 0, 17])
  assert.deepEqual(next(15, [0, 15], [0, 9]), [false, 0, 15])
})

test('the monthly report: training days, lifts against the last time before the month, and the InBody pair', () => {
  let s = store.empty()
  const set = (move: string, w: number, r: number, m: number, d: number) => (s = store.add(s, move, w, r, at(m > 10 ? 2026 : 2027, m, d)))
  set('a', 40, 10, 11, 29); set('a', 45, 10, 12, 6); set('a', 50, 8, 12, 20); set('a', 50, 9, 12, 20)
  set('b', 20, 10, 12, 7); set('b', 20, 12, 12, 21)
  set('c', 0, 10, 12, 7)
  set('d', 60, 10, 11, 30)
  s = store.measure(s, { d: '2026-12-02', v: { w: 80, m: 34 } })
  let r = store.report(s, '2026-12')
  assert.deepEqual([r.days, r.sets, r.volume], [['2026-12-06', '2026-12-07', '2026-12-20', '2026-12-21'], 6, 450 + 400 + 450 + 200 + 240])
  assert.deepEqual(r.lifts.map((l) => [l.move, l.unit, l.by, l.percent]), [['a', 'w', 10, 25], ['b', 'r', 2, 20]])
  assert.deepEqual([r.from?.d, r.to], ['2026-12-02', undefined])
  s = store.measure(s, { d: '2027-01-03', v: { w: 79, m: 34.6 } })
  r = store.report(s, '2026-12')
  assert.deepEqual([r.from?.d, r.to?.d], ['2026-12-02', '2027-01-03'])
  assert.deepEqual([store.bodyIn(s, '2027-01').from?.d, store.bodyIn(s, '2027-01').to], ['2027-01-03', undefined])
  s = store.measure(s, { d: '2027-02-20', v: { w: 78 } })
  assert.deepEqual([store.bodyIn(s, '2027-02').from?.d, store.bodyIn(s, '2027-02').to?.d], ['2027-01-03', '2027-02-20'])
  assert.deepEqual(store.bodyIn(s, '2026-10'), { from: undefined, to: undefined })
  assert.deepEqual(store.months(s), ['2026-11', '2026-12', '2027-01', '2027-02'])
  assert.deepEqual([store.report(s, '2027-02').days, store.report(s, '2027-02').lifts], [[], []])
  assert.deepEqual(store.report(store.empty(), '2026-12').sets, 0)
})

test('growth falls back to reps when the weight is the same, and has no percent from body weight', () => {
  const e = (w: number, r: number) => ({ t: 1, d: '2027-01-03', w, r })
  assert.deepEqual([store.gain(e(60, 8), e(60, 11)).unit, store.gain(e(60, 8), e(60, 11)).by], ['r', 3])
  assert.deepEqual([store.gain(e(0, 8), e(10, 8)).by, store.gain(e(0, 8), e(10, 8)).percent], [10, null])
  assert.ok(store.gain(e(0, 10), e(0, 12)).score > 0 && store.gain(e(60, 10), e(55, 10)).score < 0)
})

test('swaps, targets and rest lengths are kept, and an old or odd log still opens', () => {
  const s = { ...store.empty(), swap: { pulldown: { d: '2027-01-06', id: 'pull-ups' } }, target: { pulldown: 10 }, rest: { pulldown: 120 } }
  assert.deepEqual(store.parse(JSON.stringify(s)), s)
  assert.deepEqual(store.merge(store.empty(), s).target, { pulldown: 10 })
  assert.deepEqual(store.merge(store.empty(), s).swap, {})
  assert.deepEqual(store.parse('{"v":1,"log":{},"swap":{"a":1},"target":{"a":"x","b":0,"c":12},"rest":{"a":9999}}'), { ...store.empty(), target: { c: 12 } })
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
  assert.deepEqual(unsure, ['vf', 'bmi'])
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
  assert.deepEqual(unsure, ['water', 'protein', 'mineral'])
})

/** كلمات سطر واحد، كل كلمة مع مكان بدايتها. */
const put = (y: number, ...words: [number, string][]) => words.map(([x0, text]) => ({ text, x0, x1: x0 + 11 * text.length, y0: y, y1: y + 20 }))

test('reads the Arabic InBody270 sheet: names split over two lines, no lean mass printed', () => {
  const both = [
    put(180, [340, '175cm'], [740, '2026.11.02.'], [890, '19:30']),
    put(1370, [110, '2.61kg'], [340, '2.58kg']), put(1940, [256, '80.4']), put(2020, [256, '33.2']), put(2100, [256, '26.0']), put(2150, [248, '26.11.02']),
    put(740, [330, '70'], [394, '85'], [455, '100'], [520, '115'], [585, '130'], [650, '145'], [715, '160']), put(768, [600, '80.4']), put(834, [470, '33.2']), put(906, [610, '20.9']), put(1113, [560, '26.3']),
    // تدريج نسبة الدهون ضاعت فواصله، ونسبتها نفسها ما انقرأت.
    put(1150, [327, '50'], [388, '100'], [453, '150'], [516, '200'], [581, '250'], [647, '300'], [712, '350']),
    put(870, [1357, '0.80'], [1417, '0.90']), put(904, [1101, '0.91']), put(990, [1394, '10']), put(1018, [1179, '8']), put(366, [1213, '71/100']),
  ].flat()
  const english = [
    put(338, [640, '(L)'], [743, '43.6'], [802, '('], [840, '38.1~46.6'], [966, ')']), put(390, [640, '(kg)'], [743, '11.8'], [802, '('], [840, '10.2~12.4'], [966, ')']),
    put(440, [640, '(kg)'], [743, '4.10'], [802, '('], [840, '3.52~4.30'], [966, ')']), put(494, [640, '(kg)'], [743, '20.9'], [802, '('], [840, '8.1~16.2'], [966, ')']), put(546, [640, '(kg)'], [743, '80.4'], [802, '('], [840, '57.3~77.5'], [966, ')']),
    put(720, [1114, 'BMI']), put(530, [1275, '67.4']),
  ].flat()
  const arabic = [
    put(338, [416, 'بالجسم'], [487, 'المياه'], [541, 'إجمالي']), put(390, [528, 'البروتين']), put(440, [538, 'المعادن']), put(494, [403, 'الجسم'], [464, 'في'], [497, 'الدهون'], [567, 'كتلة']),
    // «(kg)» انقرأت «9(»، والرقم بعدها قياس وليس مدى.
    put(546, [551, 'الوزن'], [640, '9('], [743, '80.4']), put(530, [1056, 'تحقيقه'], [1112, 'المطلوب'], [1187, 'الوزن']),
    put(744, [126, 'الوزن']), put(800, [75, 'الهيكل'], [145, 'كتلة']), put(826, [100, 'العضلي']), put(866, [67, 'الدهون'], [137, 'كتلة']), put(892, [87, 'الجسم']),
    put(840, [1304, 'الورك'], [1364, '-'], [1378, 'الخصر'], [1440, 'حجم'], [1482, 'معدل']), put(956, [1301, 'الحشوية'], [1385, 'الدهون'], [1457, 'مستوى']), put(1018, [1085, 'المستوى']),
    put(1150, [48, 'المئوية'], [120, '(%)_النسبة']), put(1940, [122, 'الوزن']), put(2020, [75, 'الهيكل'], [145, 'كتلة']), put(2100, [53, 'المئوية'], [135, 'النسبة']),
    // وتاريخ السجل انقرأ مرة ثانية كأنه قياس.
    put(2150, [248, '20.4']),
  ].flat()
  const { values, unsure, date } = readSheet([...both, ...english], [...both.filter((w) => w.text !== '26.11.02'), ...arabic])
  assert.deepEqual(values, { w: 80.4, m: 33.2, f: 26, fm: 20.9, ffm: 59.5, score: 71, vf: 8, bmi: 26.3, water: 43.6, protein: 11.8, mineral: 4.1, whr: 0.91 })
  assert.ok(!['w', 'm', 'fm', 'water', 'protein', 'mineral'].some((id) => unsure.includes(id as never)))
  assert.equal(date, '2026-11-02')
})

test('reads a long body-composition receipt by the order of its lines, and leaves other papers alone', () => {
  const english = [
    put(1100, [340, '0000004417']), put(1490, [110, '2026-12-03'], [500, '20:15:']), put(1690, [690, '178.0cm:']), put(1780, [726, '81.3kg']), put(1870, [167, '(25.0-18.5)'], [588, '25.7:']),
    put(2140, [257, 'yas:31']), put(2620, [57, '(79.2-58.6)'], [758, '81.3kg']), put(2710, [161, '34'], [220, '.1kg:']), put(2810, [65, '(37.9-27.2)']), put(2900, [69, '(15.4-7.3)'], [597, '19.2kg']),
    put(2990, [74, '(65.0-55.0)'], [598, '56.4%:']), put(3080, [78, '(14.8-11.8)'], [747, '14.6kg:0==3']), put(3360, [93, '(25.0-18.5)'], [648, '25.7']), put(3450, [98, '(21.0-10.0)'], [618, '23']),
    put(3540, [103, '(<10.0)'], [384, '11.3:']), put(3636, [388, '1725Kcal']), put(3733, [113, '(1868-1528)']), put(4009, [121, '3.3kg']), put(4099, [126, '3.2kg']), put(4190, [130, '30'], [235, '.1kg']), put(4285, [135, '11.8kg']),
    put(4649, [161, '16.9%']), put(4732, [166, '17.2%']), put(5281, [190, '74.6kg']), put(5372, [199, '-6.7kg']), put(5907, [240, '1451.6'], [481, '1446.1']),
  ].flat()
  const arabic = [
    put(1690, [981, 'الطول']), put(1870, [784, 'السمنة'], [1018, 'معدل']), put(2245, [45, 'الصحية'], [293, 'النتيجة'], [565, '77']), put(2620, [757, '81.3kg:الوزن']), put(2710, [160, '34.1kg'], [411, 'العضلات'], [690, 'العظمي']),
    put(2900, [597, '19.2kg:الدهون'], [1088, 'وزن']), put(2990, [598, '56.4%'], [783, 'المياه'], [1067, 'نسبة']), put(3080, [746, '14.6'], [988, 'بروتين']), put(3540, [384, '11.3'], [600, 'المخزنة'], [836, 'الدهون']), put(3636, [389, '1725'], [953, 'حرق']),
  ].flat()
  const { values, unsure, date, parts, doubt } = readSheet(english, arabic)
  // سطر الرجل اليسار ما انقرأ، فما نخترع له رقما، وما قرأه المحرك مرة وحدة ينطلب مراجعته.
  assert.deepEqual(parts, { 'm-ra': 3.3, 'm-la': 3.2, 'm-t': 30.1, 'm-rl': 11.8, 'fp-ra': 16.9, 'fp-la': 17.2 })
  assert.deepEqual(doubt, Object.keys(parts))
  assert.deepEqual(values, { w: 81.3, m: 34.1, f: 23.6, fm: 19.2, ffm: 62.1, score: 77, vf: 11.3, bmr: 1725, bmi: 25.7, water: 45.9, protein: 14.6 })
  assert.deepEqual(unsure, ['score'])
  assert.equal(date, '2026-12-03')
  // قائمة أوزان عادية ليست إيصال قياس.
  assert.deepEqual(readSheet([put(10, [10, '20kg']), put(40, [10, '25kg']), put(70, [10, '30kg']), put(100, [10, '15kg'])].flat()).values, {})
})

/** مجسم واحد من ورقة InBody: الكيلو وتحته النسبة. العمود الأول يسار الصفحة. */
const figure = (x: number, [la, ra, t, ll, rl]: [string, string][], y = 1376) =>
  ([[la, 0, 0], [ra, 228, 0], [t, 110, 120], [ll, 0, 240], [rl, 228, 240]] as const).flatMap(([[kg, percent], dx, dy]) => [...put(y + dy, [x + dx, kg]), ...put(y + dy + 38, [x + dx, percent])])

test('reads muscle and fat of each body part, and tells the two figures and the two sides apart', () => {
  const muscle: [string, string][] = [['2.95kg', '88.5%'], ['3.14kg', '94.2%'], ['26.1kg', '94.9%'], ['9.28kg', '99.9%'], ['9.30kg', '100.1%']]
  const fat: [string, string][] = [['1.4kg', '190.1%'], ['1.3kg', '176.6%'], ['10.1kg', '194.9%'], ['3.1kg', '155.1%'], ['3.0kg', '150.1%']]
  const names = (right: number, left: number) => put(1500, [right, 'يمين'], [left, 'يسار'])
  const page = [...figure(110, muscle), ...figure(600, fat), ...put(1455, [596, '250'], [824, '250'])]
  const whole = { ffm: 60.5, fm: 19.6 }
  const { parts, doubt } = readFigures([[...page, ...names(420, 20)]], whole)
  assert.deepEqual(parts, {
    'm-ra': 3.14, 'mi-ra': 94.2, 'm-la': 2.95, 'mi-la': 88.5, 'm-t': 26.1, 'mi-t': 94.9, 'm-rl': 9.3, 'mi-rl': 100.1, 'm-ll': 9.28, 'mi-ll': 99.9,
    'f-ra': 1.3, 'fi-ra': 176.6, 'f-la': 1.4, 'fi-la': 190.1, 'f-t': 10.1, 'fi-t': 194.9, 'f-rl': 3, 'fi-rl': 150.1, 'f-ll': 3.1, 'fi-ll': 155.1,
  })
  // الأطراف تؤكد بعضها، والجذع ما له مقابل فيحتاج قراءة ثانية.
  assert.deepEqual(doubt, ['m-t', 'mi-t', 'f-t', 'fi-t'])
  assert.deepEqual(readFigures([page, page], whole).doubt, [])
  // رقم انقرأ غلط يكسر التناسب بين اليمين واليسار.
  const wrong = readFigures([page.map((w) => (w.text === '94.2%' ? { ...w, text: '84.2%' } : w))], whole)
  assert.ok(wrong.doubt.includes('mi-ra') && wrong.doubt.includes('m-ra'))
  // ورقة مطبوعة بالعكس: يمين صاحبها يسار الصفحة.
  const flipped = readFigures([[...page, ...names(20, 420)]], whole)
  assert.equal(flipped.parts['m-la'], 3.14)
  // ذراع ما انقرأت تبقى فاضية، وصفحة بلا مجسم ما يطلع منها شيء.
  const partial = readFigures([page.filter((w) => w.text !== '2.95kg')], whole).parts
  assert.ok(partial['m-la'] === undefined && partial['m-t'] === 26.1)
  assert.deepEqual(readFigures([put(10, [10, '20.5kg'], [300, '25.5kg'])], whole), { parts: {}, doubt: [] })
})

test('body parts are saved, backed up, and compared only with the same kind of sheet', () => {
  const inbody = (d: string, kg: number) => ({ d, v: { w: 80, m: 34 }, p: { 'm-ra': kg, 'mi-ra': 94 } })
  const receipt = { d: '2026-11-20', v: { w: 81 }, p: { 'm-ra': 3.6, 'fp-ra': 17 } }
  const s = [inbody('2026-11-02', 3), receipt, inbody('2026-12-02', 3.1), { d: '2026-12-20', v: { w: 79 } }].reduce(store.measure, store.empty())
  const found = store.figureOf(s)!
  assert.equal(found.now.d, '2026-12-02')
  assert.equal(found.before?.d, '2026-11-02')
  assert.equal(found.own, false)
  assert.deepEqual(store.parse(JSON.stringify(s)), s)
  assert.deepEqual(store.merge(store.empty(), s), s)
  assert.throws(() => store.parse(JSON.stringify({ ...s, body: [{ d: '2026-12-02', v: { w: 80 }, p: { 'm-ra': 900 } }] })))
  assert.equal(store.figureOf(store.measure(store.empty(), { d: '2026-12-20', v: { w: 79 } })), null)
  assert.deepEqual(store.joinParts({ 'm-ra': 3, 'mi-ra': 94 }, { 'm-la': 2.9 }), { 'm-ra': 3, 'mi-ra': 94, 'm-la': 2.9 })
  assert.deepEqual(store.joinParts({ 'm-ra': 3, 'mi-ra': 94 }, receipt.p), receipt.p)
  assert.deepEqual(store.joinParts(receipt.p, {}), receipt.p)
  assert.deepEqual(store.muscleShare(s), { value: 42.5, sinceLast: { by: 0, percent: 0 } })
})

test('says normal, below or above for each part, the way each kind of sheet means it', () => {
  const inbody = { d: '2026-12-02', v: { w: 80 }, p: { 'mi-ra': 84.9, 'mi-la': 85, 'mi-t': 89.9, 'mi-rl': 110, 'mi-ll': 110.1, 'fi-ra': 79, 'fi-la': 160, 'fi-t': 161 } }
  const muscle = (body: store.Body, height: number | null) => (['ra', 'la', 't', 'rl', 'll'] as const).map((part) => levelOf(body, part, 'muscle', height))
  assert.deepEqual(muscle(inbody, null), ['low', 'normal', 'low', 'normal', 'high'])
  assert.deepEqual((['ra', 'la', 't', 'rl'] as const).map((part) => levelOf(inbody, part, 'fat', null)), ['low', 'normal', 'high', null])
  // الإيصال: رجل طوله 1.80 طبيعي العضل، ثم نفس الجسم بذراع ضعيفة ورجل قوية.
  const lean = 22 * 1.8 ** 2 * 0.85
  const receipt = (ra: number, rl: number) => ({ d: '2026-12-03', v: { w: 72, fm: 72 - lean, bmi: 72 / 1.8 ** 2 }, p: { 'm-ra': ra, 'm-la': 3.7, 'm-t': 29.7, 'm-rl': rl, 'm-ll': 10.4, 'fp-ra': 9, 'fp-la': 10, 'fp-t': 21.1 } })
  const height = heightOf([], receipt(3.7, 10.4))
  assert.ok(Math.abs(height! - 1.8) < 1e-9)
  assert.deepEqual(muscle(receipt(3.7, 10.4), height), ['normal', 'normal', 'normal', 'normal', 'normal'])
  const uneven = muscle(receipt(2.9, 12.4), height)
  assert.deepEqual([uneven[0], uneven[3]], ['low', 'high'])
  assert.deepEqual((['ra', 'la', 't'] as const).map((part) => levelOf(receipt(3.7, 10.4), part, 'fat', height)), ['low', 'normal', 'high'])
  // بدون الطول أو بدون جزء ما نحكم بالتخمين.
  assert.equal(levelOf(receipt(3.7, 10.4), 'ra', 'muscle', null), null)
  assert.equal(levelOf({ ...receipt(3.7, 10.4), p: { 'm-ra': 3.7 } }, 'ra', 'muscle', height), null)
})

test('the body is drawn from the kilos of each part, and the height comes from any sheet', () => {
  const old = { d: '2026-11-02', v: { w: 81, bmi: 25 } }
  const now = { d: '2026-12-02', v: { w: 80 }, p: { 'm-ra': 3, 'f-ra': 1.2, 'm-t': 26, 'f-t': 9, 'm-ll': 9, 'fp-ll': 25 } }
  assert.equal(heightOf([old, now], now), 1.8)
  assert.equal(heightOf([now], now), null)
  // الطرف الناقص يأخذ رقم أخوه، والدهون من نسبتها إذا ما انطبع وزنها.
  assert.deepEqual(buildOf(now, 1.8), { height: 1.8, parts: { ra: { lean: 3, fat: 1.2 }, la: { lean: 3, fat: 1.2 }, t: { lean: 26, fat: 9 }, rl: { lean: 9, fat: 3 }, ll: { lean: 9, fat: 3 } } })
  assert.equal(buildOf({ ...now, p: { 'm-ra': 3, 'f-ra': 1.2, 'm-rl': 9, 'f-rl': 3 } }, 1.8), null)
  assert.equal(buildOf(old, 1.8), null)
})

test('joins letters that a PDF stores one by one, Arabic from right to left', () => {
  const at = (text: string, x0: number, x1: number) => ({ text, x0, x1, y0: 0, y1: 14 })
  const letters = [at('49', 0, 16), at('.3', 16, 28), at('ن', 60, 66), at('ز', 66, 72), at('و', 72, 80), at('ل', 80, 84), at('ا', 84, 88), at('ه', 95, 100), at('ذ', 100, 106)]
  assert.deepEqual(joinPieces(letters).map((w) => w.text), ['49.3', 'الوزن', 'ذه'])
})
