import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { audioEngine } from '../lib/audio'
import { TREE_HEIGHT, type Mode } from '../lib/config'
import { makeRadialTexture } from '../lib/textures'

function starShape(outer: number, inner: number, points = 5) {
  const shape = new THREE.Shape()
  const total = points * 2
  for (let i = 0; i < total; i++) {
    const radius = i % 2 === 0 ? outer : inner
    const angle = (i / total) * Math.PI * 2 + Math.PI / 2
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return shape
}

interface Props {
  mode: Mode
  position?: [number, number, number]
  /** 亮度倍率，1 = 原始亮度 */
  brightness?: number
}

export default function Star({
  mode,
  position = [0, TREE_HEIGHT / 2 + 0.72, 0],
  brightness = 1,
}: Props) {
  const groupRef = useRef<THREE.Group>(null!)
  const rootRef = useRef<THREE.Group>(null!)
  const haloRef = useRef<THREE.Sprite>(null)
  const smoothLevel = useRef(0)

  const geometry = useMemo(() => {
    const shape = starShape(0.86, 0.365, 5)
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
      curveSegments: 1,
    })
    geo.center()
    return geo
  }, [])

  const haloTexture = useMemo(
    () =>
      makeRadialTexture([
        [0, 'rgba(255,238,200,0.95)'],
        [0.22, 'rgba(255,214,140,0.55)'],
        [0.55, 'rgba(255,190,110,0.16)'],
        [1, 'rgba(255,180,90,0)'],
      ]),
    [],
  )

  useEffect(() => {
    return () => {
      geometry.dispose()
      haloTexture.dispose()
    }
  }, [geometry, haloTexture])

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    // 音频能量先低通，避免逐帧频谱让星星大小/光晕一起抖
    smoothLevel.current += (audioEngine.getLevel() - smoothLevel.current) * Math.min(1, dt * 1.2)
    const level = smoothLevel.current

    if (groupRef.current) {
      // 摇摆而不是整圈自转，保证五角星形状始终可辨
      groupRef.current.rotation.y = Math.sin(t * 0.55) * 0.32
      groupRef.current.rotation.z = Math.sin(t * 0.42 + 1.1) * 0.06
      const s = 1 + Math.sin(t * 1.7) * 0.05 + level * 0.22
      groupRef.current.scale.setScalar(s)
    }
    if (haloRef.current) {
      const s = 1.65 + Math.sin(t * 1.7) * 0.12 + level * 0.5
      haloRef.current.scale.setScalar(s)
      const mat = haloRef.current.material as THREE.SpriteMaterial
      mat.opacity = (0.34 + level * 0.28) * brightness
    }
    if (rootRef.current) {
      const target = mode === 'FLOAT' ? 0.0001 : 1
      const next = rootRef.current.scale.x + (target - rootRef.current.scale.x) * 0.08
      rootRef.current.scale.setScalar(next)
      rootRef.current.visible = next > 0.01
    }
  })

  return (
    <group ref={rootRef} position={position}>
      <sprite ref={haloRef}>
        <spriteMaterial
          map={haloTexture}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          opacity={0.34 * brightness}
          toneMapped={false}
        />
      </sprite>

      <group ref={groupRef}>
        <mesh geometry={geometry} castShadow={false}>
          <meshStandardMaterial
            color="#ffe9b8"
            emissive="#ffcf70"
            emissiveIntensity={0.95 * brightness}
            metalness={0.85}
            roughness={0.22}
            envMapIntensity={1.2}
          />
        </mesh>
      </group>

      <pointLight position={[0, 0, 0]} color="#ffd98a" intensity={22 * brightness} distance={20} decay={2} />
    </group>
  )
}
