import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * 没有环境贴图时，metalness 高的材质会渲染成纯黑。
 * 用 RoomEnvironment 走一遍 PMREM，给金属彩球和礼盒丝带一点反射。
 */
export default function EnvSetup({ intensity = 0.35 }: { intensity?: number }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const target = pmrem.fromScene(room as unknown as THREE.Scene, 0.04)
    scene.environment = target.texture
    scene.environmentIntensity = intensity
    pmrem.dispose()

    return () => {
      scene.environment = null
      target.dispose()
    }
  }, [gl, scene, intensity])

  return null
}
