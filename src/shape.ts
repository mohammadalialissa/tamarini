import * as THREE from 'three'
import { Library } from './player/asset'
import { paints, skinMaterial, studio } from './player/material'
import { Skin } from './player/skin'
import type { Build } from './build.ts'
import { PARTS, type Part } from './segments.ts'

const FIRE = 0xff5a1f
/** نفس وقفة الصور الثابتة ومكان كاميرتها، حتى يحل المجسم محلها بدون قفزة. */
const [CLIP, MOMENT, MIDDLE, TALL] = ['dumbbell-lateral-raise', 0.17, 0.98, 1.98]
/** كثافة العضل والدهون، كيلو لكل لتر. */
const [LEAN, FAT] = [1.1, 0.9]
const SLICES = 64
const SMOOTH = 48
/** نقطتان على الصدر تتقارب حولهما النقاط، فيبقى مكانهما نتوء بعد التنعيم العادي. */
const [PEAK, NEAR] = [[0.113, 1.31], 0.05]

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const ease = (t: number) => t * t * (3 - 2 * t)
type Limb = Exclude<Part, 't'>
const CHAINS: Record<Limb, string[][]> = {
  ra: [['upperR'], ['fore0R', 'fore1R', 'fore2R'], ['gripR']],
  la: [['upperL'], ['fore0L', 'fore1L', 'fore2L'], ['gripL']],
  rl: [['thighR'], ['shinR'], ['footR']],
  ll: [['thighL'], ['shinL'], ['footL']],
}

/**
 * جسم المستخدم التقريبي. نبدأ من مجسم التطبيق، ونغيّر سماكة كل جزء حتى يصير حجمه
 * نفس حجم عضله ودهونه المكتوبة في الورقة. الطول والعظم ما يتغيرون.
 */
export class Shape {
  /** النقاط قبل التشكيل: مرة بتفاصيل العضل، ومرة ناعمة كأن فوقها دهون. */
  private readonly sharp: Float32Array
  private readonly soft: Float32Array
  private readonly triangles: Uint16Array
  private readonly weld: Uint16Array
  /** حصة كل جزء من كل نقطة. */
  private readonly share: Record<Part, Float32Array>
  /** حصة الكف والقدم، وهذي ما تتغير. */
  private readonly tips: Float32Array
  private readonly joints: Record<Limb, THREE.Vector3[]>
  private readonly links: Record<Limb, Float32Array[]>
  private readonly height: number
  private readonly body = new THREE.BufferGeometry()
  private readonly paint = paints()
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(6, 1, 0.1, 200)
  private readonly figure: THREE.Mesh
  private turn = 0

  static async load(canvas: HTMLCanvasElement) {
    const library = new Library('data')
    const clip = await library.clip(CLIP, 'male')
    const [rig, texture] = await Promise.all([library.rig(clip.header.rig), new THREE.TextureLoader().loadAsync(library.skin('male'))])
    texture.colorSpace = THREE.SRGBColorSpace
    texture.flipY = false
    texture.anisotropy = 4
    const skin = new Skin(clip, rig)
    skin.pose(Math.round(MOMENT * skin.frames))
    return new Shape(canvas, skin, rig.header.joints, { spans: rig.array('spans', Uint8Array), bones: rig.array('bones', Uint8Array), bind: rig.floats('bind'), uv: rig.array('uv', Uint16Array) }, texture)
  }

  private constructor(readonly canvas: HTMLCanvasElement, skin: Skin, names: string[], rig: { spans: Uint8Array; bones: Uint8Array; bind: Float32Array; uv: Uint16Array }, texture: THREE.Texture) {
    this.weld = skin.weld
    const { indices, triangles } = closed(skin)
    this.triangles = triangles
    this.sharp = skin.points.slice()
    const count = rig.spans.length
    const weights = names.map(() => new Float32Array(count))
    for (let i = 0, c = 0; i < count; i++) for (let j = 0; j < rig.spans[i]; j++, c++) weights[rig.bones[c]][i] += rig.bind[4 * c + 3]
    const of = (...bones: string[]) => {
      const out = new Float32Array(count)
      for (const bone of bones) weights[names.indexOf(bone)].forEach((w, i) => (out[i] += w))
      return out
    }
    this.links = Object.fromEntries(Object.entries(CHAINS).map(([id, chain]) => [id, chain.map((bones) => of(...bones))])) as Shape['links']
    const limbs = Object.keys(CHAINS) as Limb[]
    this.share = { t: of('pelvis', 'chest') } as Shape['share']
    for (const id of limbs) this.share[id] = of(...CHAINS[id].flat())
    this.tips = of('gripL', 'gripR', 'footL', 'footR', 'head')
    this.soft = this.softened()
    // المفصل: وسط النقاط التي تتقاسمها عظمتان.
    const between = (a: Float32Array, b: Float32Array) => {
      const at = new THREE.Vector3()
      let total = 0
      for (let i = 0; i < count; i++) {
        const w = a[i] * b[i]
        if (!w) continue
        total += w
        at.x += w * this.sharp[3 * i]
        at.y += w * this.sharp[3 * i + 1]
        at.z += w * this.sharp[3 * i + 2]
      }
      return at.divideScalar(total)
    }
    this.joints = Object.fromEntries(limbs.map((id) => {
      const [upper, lower, tip] = this.links[id]
      return [id, [between(this.share.t, upper), between(upper, lower), between(lower, tip)]]
    })) as Shape['joints']
    let [low, high] = [Infinity, -Infinity]
    for (let i = 1; i < this.sharp.length; i += 3) [low, high] = [Math.min(low, this.sharp[i]), Math.max(high, this.sharp[i])]
    this.height = high - low

    for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 1], ['wear', 1]] as const) this.body.setAttribute(name, new THREE.BufferAttribute(new Float32Array(this.weld.length * size), size))
    this.body.setAttribute('uv', new THREE.BufferAttribute(rig.uv, 2, true))
    this.body.setIndex(new THREE.BufferAttribute(indices, 1))
    this.figure = new THREE.Mesh(this.body, skinMaterial(texture, this.paint))
    this.figure.frustumCulled = false
    this.scene.add(this.figure)
    studio(this.scene, this.camera, FIRE)
    this.camera.position.set(0, MIDDLE, TALL / (2 * Math.tan(THREE.MathUtils.degToRad(3))))
    this.paint.tint.value.set(FIRE)
    this.paint.most.value = 0.95
    this.paint.gain.value = 1
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  }

  /** النقاط بعد تنعيم حدود العضلات. الوجه والكفوف والقدمين تبقى كما هي. */
  private softened() {
    const { sharp, triangles, tips } = this
    const smooth = (from: Float32Array, faces: Uint16Array, passes: number, much: (i: number) => number) => {
      let [now, next] = [from.slice(), new Float32Array(from.length)]
      const around = new Uint8Array(tips.length)
      for (const id of faces) around[id] += 2
      for (let pass = 0; pass < passes; pass++) {
        next.fill(0)
        for (let i = 0; i < faces.length; i += 3) for (let a = 0; a < 3; a++) for (let b = 1; b < 3; b++) {
          const [to, from] = [3 * faces[i + a], 3 * faces[i + ((a + b) % 3)]]
          next[to] += now[from]
          next[to + 1] += now[from + 1]
          next[to + 2] += now[from + 2]
        }
        // كل ثلاث خطوات تنعيم خطوة عكسها، حتى ما ينكمش الجسم كثير.
        const step = pass % 4 === 3 ? -0.6 : 0.6
        for (let i = 0; i < tips.length; i++) for (let c = 3 * i; c < 3 * i + 3; c++) next[c] = around[i] ? now[c] + step * much(i) * (next[c] / around[i] - now[c]) : now[c]
        ;[now, next] = [next, now]
      }
      return now
    }
    const peak = Float32Array.from(tips, (_, i) => {
      const [x, y, z] = sharp.subarray(3 * i, 3 * i + 3)
      return z > 0 ? clamp(1.6 - (1.6 * Math.hypot(Math.abs(x) - PEAK[0], y - PEAK[1])) / NEAR, 0, 1) : 0
    })
    const chest = triangles.filter((_, i) => [0, 1, 2].some((k) => peak[triangles[i - (i % 3) + k]]))
    return smooth(smooth(sharp, triangles, SMOOTH, (i) => 1 - tips[i]), chest, 240, (i) => peak[i])
  }

  /** حجم الجزء، أو حجم كل شريحة منه، من بعد سطحه عن محوره. ينفع لجزء مفتوح الطرفين. */
  private volume(points: Float32Array, share: Float32Array, axis: (i: number) => [number, number, number], slice?: (y: number) => number) {
    const out = new Float64Array(slice ? SLICES : 1)
    const { triangles } = this
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]]
      const w = (share[a] + share[b] + share[c]) / 3
      if (w < 0.01) continue
      const at = (id: number, k: number) => points[3 * id + k]
      const [ux, uy, uz, vx, vy, vz] = [at(b, 0) - at(a, 0), at(b, 1) - at(a, 1), at(b, 2) - at(a, 2), at(c, 0) - at(a, 0), at(c, 1) - at(a, 1), at(c, 2) - at(a, 2)]
      const middle = (k: number) => (at(a, k) + at(b, k) + at(c, k)) / 3
      const [mx, my, mz] = [middle(0), middle(1), middle(2)]
      const [ox, oy, oz] = axis(a)
      const part = (w * ((mx - ox) * (uy * vz - uz * vy) + (my - oy) * (uz * vx - ux * vz) + (mz - oz) * (ux * vy - uy * vx))) / 4
      out[slice ? slice(my) : 0] += part
    }
    return out
  }

  /** يشكّل الجسم. `amount` من 0 (مجسم التطبيق) إلى 1 (جسمه كاملا). */
  form(build: Build, amount = 1) {
    const { share, links, joints, sharp, soft, tips } = this
    const count = tips.length
    const { parts } = build
    // كل ما قلّت الدهون بانت حدود العضل.
    const fatty = (id: Part) => parts[id].fat / (parts[id].fat + parts[id].lean)
    const hidden = Object.fromEntries(PARTS.map(({ id }) => [id, amount * clamp((fatty(id) - 0.07) / 0.2, 0, 0.95)])) as Record<Part, number>
    const base = new Float32Array(sharp.length)
    for (let i = 0; i < count; i++) {
      const t = PARTS.reduce((n, { id }) => n + share[id][i] * hidden[id], 0)
      for (let c = 3 * i; c < 3 * i + 3; c++) base[c] = sharp[c] + t * (soft[c] - sharp[c])
    }
    // لترات الورقة بمقاس المجسم، لأن المجسم أطول أو أقصر منه.
    const scale = (this.height / build.height) ** 3 / 1000
    const liters = (id: Part) => ({ lean: (parts[id].lean / LEAN) * scale, fat: (parts[id].fat / FAT) * scale })

    // الجذع: العضل يكبّره كله، والدهون الزايدة أغلبها عند البطن ولقدام.
    let [low, high] = [Infinity, -Infinity]
    for (let i = 0; i < count; i++) if (share.t[i] > 0.5) [low, high] = [Math.min(low, base[3 * i + 1]), Math.max(high, base[3 * i + 1])]
    const slice = (y: number) => clamp(Math.floor((SLICES * (y - low)) / (high - low)), 0, SLICES - 1)
    const [front, back] = [new Float64Array(SLICES).fill(-9), new Float64Array(SLICES).fill(9)]
    for (let i = 0; i < count; i++) if (share.t[i] > 0.5) {
      const s = slice(base[3 * i + 1])
      front[s] = Math.max(front[s], base[3 * i + 2])
      back[s] = Math.min(back[s], base[3 * i + 2])
    }
    const center = blur(front.map((z, s) => (z > back[s] ? (z + back[s]) / 2 : 0)))
    const area = blur(this.volume(base, share.t, (i) => [0, base[3 * i + 1], center[slice(base[3 * i + 1])]], slice))
    const whole = area.reduce((a, b) => a + b, 0)
    const trunk = liters('t')
    const lining = 0.1 * trunk.lean
    const extra = Math.max(0, trunk.fat - lining)
    const lean = (trunk.lean + Math.min(trunk.fat, lining)) / whole
    const pile = Float64Array.from({ length: SLICES }, (_, s) => {
      const y = (low + ((s + 0.5) / SLICES) * (high - low)) / this.height
      return Math.exp(-(((y - 0.585) / 0.075) ** 2)) + 0.25 * Math.exp(-(((y - 0.7) / 0.09) ** 2))
    })
    const piled = pile.reduce((a, b) => a + b, 0)
    const grow = blur(area.map((a, s) => clamp(lean + (extra * pile[s]) / piled / Math.max(a, whole / SLICES / 4), 0.5, 2.6)))
    const trunkAt = (x: number, y: number, z: number, out: THREE.Vector3) => {
      const at = clamp((SLICES * (y - low)) / (high - low) - 0.5, 0, SLICES - 1.001)
      const s = Math.floor(at)
      const mix = (list: Float64Array) => list[s] + (at - s) * (list[s + 1] - list[s])
      const [g, c] = [mix(grow), mix(center)]
      const belly = clamp(g / lean - 1, 0, 1.5)
      const [wide, deep] = [g ** 0.42, g ** 0.58]
      const half = (mix(front) - mix(back)) / 2
      return out.set(x * wide, y, c + (z - c) * deep + 0.3 * half * (deep - 1) * Math.min(1, 2 * belly))
    }

    const spot = new THREE.Vector3()
    // الطرف يتحرك مع مفصله لما يعرض الجذع أو يضيق.
    const pushed = (at: THREE.Vector3) => trunkAt(at.x, at.y, at.z, spot).sub(at).clone()
    const limbs = (Object.keys(CHAINS) as Limb[]).map((id) => {
      const [a, b, c] = joints[id]
      const lines = [new THREE.Line3(a, b), new THREE.Line3(b, c)]
      const dirs = lines.map((l) => l.delta(new THREE.Vector3()).normalize())
      const [upper, lower, tip] = links[id]
      const line = (i: number) => (upper[i] >= lower[i] + tip[i] ? 0 : 1)
      const foot = new THREE.Vector3()
      const onAxis = (i: number, k = line(i)): [number, number, number] => {
        foot.fromArray(base, 3 * i)
        const t = foot.sub(lines[k].start).dot(dirs[k])
        return foot.copy(lines[k].start).addScaledVector(dirs[k], t).toArray()
      }
      const moving = upper.map((w, i) => w + lower[i])
      const [size] = this.volume(base, moving, onAxis)
      const [ends] = this.volume(base, tip, onAxis)
      const { lean: l, fat: f } = liters(id)
      const s = Math.sqrt(clamp((l + f - Math.max(0, ends)) / size, 0.4, 2.2))
      return { upper, lower, tip, s, onAxis, shift: pushed(a) }
    })

    const out = new Float32Array(base.length)
    const [p, q] = [new THREE.Vector3(), new THREE.Vector3()]
    for (let i = 0; i < count; i++) {
      p.fromArray(base, 3 * i)
      const goal = q.set(0, 0, 0)
      let left = 1
      if (share.t[i]) {
        goal.addScaledVector(trunkAt(p.x, p.y, p.z, spot), share.t[i])
        left -= share.t[i]
      }
      for (const limb of limbs) {
        for (const [k, w, s] of [[0, limb.upper[i], limb.s], [1, limb.lower[i], limb.s], [1, limb.tip[i], 1 + 0.35 * (limb.s - 1)]] as const) {
          if (!w) continue
          const [x, y, z] = limb.onAxis(i, k)
          goal.x += w * (x + s * (p.x - x) + limb.shift.x)
          goal.y += w * (y + s * (p.y - y) + limb.shift.y)
          goal.z += w * (z + s * (p.z - z) + limb.shift.z)
          left -= w
        }
      }
      goal.addScaledVector(p, Math.max(0, left))
      p.lerp(goal, amount).toArray(out, 3 * i)
    }
    this.paint.calm.value = 0.75 * PARTS.reduce((n, { id }) => n + hidden[id], 0) / PARTS.length
    this.fill(out)
  }

  private fill(points: Float32Array) {
    const { triangles, weld, body } = this
    const normals = new Float32Array(points.length)
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [3 * triangles[i], 3 * triangles[i + 1], 3 * triangles[i + 2]]
      const [ux, uy, uz, vx, vy, vz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2], points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      for (const k of [a, b, c]) {
        normals[k] += x
        normals[k + 1] += y
        normals[k + 2] += z
      }
    }
    const [position, normal] = [body.getAttribute('position'), body.getAttribute('normal')]
    for (let i = 0; i < weld.length; i++) {
      const k = 3 * weld[i]
      const length = Math.hypot(normals[k], normals[k + 1], normals[k + 2]) || 1
      position.setXYZ(i, points[k], points[k + 1], points[k + 2])
      normal.setXYZ(i, normals[k] / length, normals[k + 1] / length, normals[k + 2] / length)
    }
    // الشورت: موجب داخله وسالب خارجه، والحافة عند الصفر.
    const wear = body.getAttribute('wear')
    const { rl, ll } = this.joints
    for (let i = 0; i < weld.length; i++) {
      const [id, x, y] = [weld[i], points[3 * weld[i]], points[3 * weld[i] + 1]]
      const [hip, knee] = x * rl[0].x > 0 ? rl : ll
      const arm = this.share.ra[id] + this.share.la[id]
      wear.setX(i, arm > 0.05 ? -1 : Math.min(0.42 - (hip.y - y) / (hip.y - knee.y), (0.553 * this.height - y) / (hip.y - knee.y)))
    }
    wear.needsUpdate = true
    position.needsUpdate = normal.needsUpdate = true
  }

  /** قوة لون كل جزء، من 0 إلى 1. */
  color(level: Record<Part, number>) {
    const paint = this.body.getAttribute('paint')
    for (let i = 0; i < this.weld.length; i++) paint.setX(i, PARTS.reduce((n, { id }) => n + this.share[id][this.weld[i]] * level[id], 0))
    paint.needsUpdate = true
  }

  render(turn = 0) {
    this.turn = turn
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth) return
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
    this.figure.rotation.y = turn
    this.renderer.render(this.scene, this.camera)
  }

  /** يتحول قدام المستخدم من مجسم التطبيق إلى جسمه. يكمّل حتى لو بدّل بين العضلات والدهون. */
  morph(build: Build, seconds: number, stopped: () => boolean) {
    const start = performance.now()
    const step = () => {
      if (stopped()) return
      const t = Math.min(1, (performance.now() - start) / 1000 / seconds)
      this.form(build, ease(t))
      this.render(this.turn)
      if (t < 1) requestAnimationFrame(step)
    }
    step()
  }

  get lost() {
    return this.renderer.getContext().isContextLost()
  }
}

/** في المجسم الأصلي مثلثات ناقصة، تبان ثقوبا صغيرة لما يتغير الشكل. نسدّها. */
function closed({ indices, triangles, weld }: Skin) {
  const drawn = new Map<number, number>()
  weld.forEach((id, i) => drawn.has(id) || drawn.set(id, i))
  const edges = new Map<number, number>()
  for (let i = 0; i < triangles.length; i++) edges.set(triangles[i] * 65536 + triangles[i % 3 === 2 ? i - 2 : i + 1], i)
  const next = new Map<number, number>()
  for (const edge of edges.keys()) {
    const [a, b] = [Math.floor(edge / 65536), edge % 65536]
    if (!edges.has(b * 65536 + a)) next.set(b, a)
  }
  const extra: number[] = []
  for (const start of [...next.keys()]) {
    const loop: number[] = []
    for (let at: number | undefined = start; at !== undefined && loop.length < 9; at = next.get(at)) {
      if (loop.length && at === start) break
      loop.push(at)
    }
    if (loop.length > 8 || next.get(loop.at(-1)!) !== start) continue
    for (let k = 1; k < loop.length - 1; k++) extra.push(loop[0], loop[k], loop[k + 1])
    for (const id of loop) next.delete(id)
  }
  return { triangles: Uint16Array.from([...triangles, ...extra]), indices: Uint16Array.from([...indices, ...extra.map((id) => drawn.get(id)!)]) }
}

/** متوسط الجيران، حتى ما تطلع حافة بين شريحة وشريحة. */
function blur(list: Float64Array) {
  let now = list
  for (let pass = 0; pass < 4; pass++) now = now.map((n, i) => ((now[i - 1] ?? n) + 2 * n + (now[i + 1] ?? n)) / 4)
  return now
}
