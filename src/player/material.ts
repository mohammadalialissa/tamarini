import * as THREE from 'three'

export const paints = () => ({
  tint: { value: new THREE.Color() },
  bias: { value: 0 },
  gain: { value: 0 },
  most: { value: 0 },
  /** Colour of the shorts. Without a `wear` attribute there are none. */
  cloth: { value: new THREE.Color(0x24242b) },
  /** How far the drawn muscle fibres fade: 0 keeps them, 1 leaves plain skin. */
  calm: { value: 0 },
})

/** The skin, with a colour that is painted per vertex. */
export function skinMaterial(map: THREE.Texture, paint: ReturnType<typeof paints>) {
  const material = new THREE.MeshStandardMaterial({ map, color: 0xcad5e1, roughness: 0.6, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    for (const [name, uniform] of Object.entries(paint)) shader.uniforms['paint_' + name] = uniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float paint, wear;\nvarying float vPaint, vWear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;\nvWear = wear;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vPaint, vWear;\nuniform vec3 paint_tint, paint_cloth;\nuniform float paint_bias, paint_gain, paint_most, paint_calm;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, textureLod(map, vMapUv, 7.0).rgb * diffuse, paint_calm);
          float mark = smoothstep(0.0, 1.0, clamp(paint_bias + vPaint * paint_gain, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, paint_tint, paint_most * mark);
          diffuseColor.rgb = mix(diffuseColor.rgb, paint_cloth, smoothstep(0.0, max(fwidth(vWear) * 1.5, 1e-5), vWear));`,
      )
  }
  return material
}

/** Studio light for a dark page. It is fixed to the camera, so the body keeps its bright edge from every side. */
export function studio(scene: THREE.Scene, camera: THREE.Camera, accent: THREE.ColorRepresentation) {
  scene.add(camera, new THREE.HemisphereLight(0xffffff, 0x2a2d36, 0.8))
  for (const [color, strength, ...at] of [
    [0xffffff, 2.7, -2.6, 3.4, 2.4],
    [0xffffff, 0.35, 3, 0.5, 3],
    [accent, 5, 3, 1.4, -2.6],
    [accent, 3.4, -3, 1, -2.8],
  ] as [THREE.ColorRepresentation, number, number, number, number][]) {
    const light = new THREE.DirectionalLight(color, strength)
    light.position.set(at[0], at[1], at[2])
    camera.add(light, light.target)
  }
}
