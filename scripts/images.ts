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

Object.assign(window, {
  shot: async (o: Shot) => {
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
  },
  ready: true,
})
