/** يعمل داخل المتصفح: يرسم صور التمارين وصور الأيام بنفس إضاءة التطبيق. */
import * as THREE from 'three'
import { ExercisePlayer } from '../src/player/index'

interface Shot {
  id: string; shares: number[]; w: number; h: number; at: number
  /** أجزاء المشهد الظاهرة. الكل إذا لم تُحدد. */
  keep?: number[]
  from?: [number, number, number]; target?: [number, number, number]; height?: number
  zoom?: number
}

const canvas = document.querySelector('canvas')!
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const player: any = new ExercisePlayer(canvas, { data: 'data', accent: 0xff5a1f })

/** جسم التحليل المقطعي: صورة رمادية، وفوقها كل جزء لحاله ملون وحوله شفاف. الجهات مثل المراية: يمين الصورة يمينك. */
async function bodyParts(o: Shot) {
  await shot(o)
  const { skin, body } = player.loaded
  const names: string[] = skin.joints.map((j: { name: string }) => j.name)
  const paint = body.getAttribute('paint') as THREE.BufferAttribute
  const [first, copy] = [document.createElement('canvas'), document.createElement('canvas')]
  for (const c of [first, copy]) [c.width, c.height] = [o.w, o.h]
  const pixels = (level: (bone: string) => boolean) => {
    const weights = new Float32Array(skin.spans.length)
    for (let i = 0, c = 0; i < weights.length; i++) for (let j = 0; j < skin.spans[i]; j++, c++) if (level(names[skin.bones[c]])) weights[i] += skin.bind[4 * c + 3]
    skin.weld.forEach((id: number, i: number) => paint.setX(i, weights[id]))
    paint.needsUpdate = true
    player.paint.most.value = 0.95
    player.paint.bias.value = 0
    player.paint.gain.value = 1
    player.paint.tint.value.copy(player.accent)
    player.renderer.render(player.scene, player.camera)
    const ctx = copy.getContext('2d', { willReadFrequently: true })!
    ctx.clearRect(0, 0, o.w, o.h)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, o.w, o.h)
  }
  const save = (image: ImageData) => {
    first.getContext('2d')!.putImageData(image, 0, 0)
    return first.toDataURL('image/webp', 0.84)
  }
  const [gray, lit] = [pixels(() => false), pixels(() => true)]
  const arm = /^(upper|fore|grip)/
  const leg = /^(thigh|shin|foot)/
  const parts: Record<string, (bone: string) => boolean> = {
    ra: (b) => arm.test(b) && b.endsWith('R'), la: (b) => arm.test(b) && b.endsWith('L'),
    rl: (b) => leg.test(b) && b.endsWith('R'), ll: (b) => leg.test(b) && b.endsWith('L'),
    t: (b) => b === 'chest' || b === 'pelvis',
  }
  const out: Record<string, string> = { body: save(gray) }
  for (const [name, test] of Object.entries(parts)) {
    const one = pixels(test)
    for (let i = 0; i < one.data.length; i += 4) {
      let [changed, full] = [0, 0]
      for (let k = 0; k < 3; k++) {
        changed += Math.abs(one.data[i + k] - gray.data[i + k])
        full += Math.abs(lit.data[i + k] - gray.data[i + k])
        one.data[i + k] = lit.data[i + k]
      }
      one.data[i + 3] = full > 12 ? Math.min(1, changed / full) * lit.data[i + 3] : 0
    }
    out[`body-${name}`] = save(one)
  }
  return out
}

const shot = async (o: Shot) => {
  canvas.style.width = `${o.w}px`
  canvas.style.height = `${o.h}px`
  player.renderer.setPixelRatio(1)
  await player.load(o.id, 'male', o.shares)
  player.pause()
  player.controls.autoRotate = false
  player.seek(Math.round(o.at * player.frames))
  const parts = player.loaded.group.children as THREE.Object3D[]
  // ظل الأرض أسود، فلا يظهر على خلفية غامقة.
  parts.forEach((part, i) => (part.visible = o.keep ? o.keep.includes(i) : part.visible && !(part as THREE.Mesh).material?.toString().includes('Basic') && i < parts.length - 1))
  player.renderer.setSize(o.w, o.h, false)
  player.camera.aspect = o.w / o.h
  player.camera.updateProjectionMatrix()
  const home = player.view(player.loaded.skin.clip.header.camera)
  player.look({
    target: o.target ? new THREE.Vector3(...o.target) : home.target,
    from: o.from ? new THREE.Vector3(...o.from).normalize() : home.from,
    distance: o.height ? o.height / (2 * Math.tan(THREE.MathUtils.degToRad(3))) : home.distance * (o.zoom ?? 1),
  })
  player.renderer.render(player.scene, player.camera)
  return canvas.toDataURL('image/webp', 0.86)
}

Object.assign(window, { shot, bodyParts, ready: true })
