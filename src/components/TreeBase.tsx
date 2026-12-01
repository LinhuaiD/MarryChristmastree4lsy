import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { TREE_HEIGHT, type Mode } from '../lib/config'
import { makeRadialTexture } from '../lib/textures'

const TRUNK_TOP = -TREE_HEIGHT / 2 + 0.5
const TRUNK_HEIGHT = 1.45
const TRUNK_CENTER = TRUNK_TOP - TRUNK_HEIGHT / 2
const GROUND_Y = TRUNK_CENTER - TRUNK_HEIGHT / 2 - 0.06

interface Props {
  mode: Mode
}

/**
 * 地面沿用参考页的做法：一块打在雪地上的圆形光斑，树影压在上面。
 * 粒子树没有真实投影，阴影全是贴地的径向渐变。
 */
export default function TreeBase({ mode }: Props) {
  const groupRef = useRef<THREE.Group>(null!)

  const groundTex = useMemo(
    () =>
      makeRadialTexture([
        [0, 'rgba(250,247,240,0.88)'],
        [0.42, 'rgba(242,236,226,0.76)'],
        [0.66, 'rgba(226,217,204,0.44)'],
        [0.82, 'rgba(190,180,168,0.14)'],
        [0.93, 'rgba(140,132,124,0.05)'],
        [1, 'rgba(0,0,0,0)'],
      ]),
    [],
  )

  const shadowTex = useMemo(
    () =>
      makeRadialTexture([
        [0, 'rgba(10,12,18,0.92)'],
        [0.32, 'rgba(10,12,18,0.82)'],
        [0.58, 'rgba(10,12,18,0.58)'],
        [0.8, 'rgba(10,12,18,0.2)'],
        [1, 'rgba(10,12,18,0)'],
      ]),
    [],
  )

  const coreShadowTex = useMemo(
    () =>
      makeRadialTexture([
        [0, 'rgba(8,9,14,0.9)'],
        [0.45, 'rgba(8,9,14,0.72)'],
        [0.75, 'rgba(8,9,14,0.28)'],
        [1, 'rgba(8,9,14,0)'],
      ]),
    [],
  )

  useEffect(() => {
    return () => {
      groundTex.dispose()
      shadowTex.dispose()
      coreShadowTex.dispose()
    }
  }, [groundTex, shadowTex, coreShadowTex])

  useFrame(() => {
    if (!groupRef.current) return
    const target = mode === 'FLOAT' ? 0.0001 : 1
    const next = groupRef.current.scale.x + (target - groupRef.current.scale.x) * 0.08
    groupRef.current.scale.setScalar(next)
    groupRef.current.visible = next > 0.01
  })

  return (
    <group ref={groupRef}>
      {/* 雪地光斑 */}
      <mesh position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={0}>
        <planeGeometry args={[22, 22]} />
        <meshBasicMaterial map={groundTex} transparent depthWrite={false} toneMapped={false} />
      </mesh>

      {/* 树影：树底向外铺开一大片，边缘柔化 */}
      <mesh position={[0, GROUND_Y + 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <planeGeometry args={[15, 15]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} toneMapped={false} />
      </mesh>

      {/* 树干 */}
      <mesh position={[0, TRUNK_CENTER, 0]}>
        <cylinderGeometry args={[0.5, 0.72, TRUNK_HEIGHT, 28, 1]} />
        <meshStandardMaterial
          color="#583728"
          roughness={0.85}
          metalness={0.08}
          envMapIntensity={0.7}
          emissive="#3d1c0b"
          emissiveIntensity={1.4}
        />
      </mesh>

      {/* 根盘：把树干和地面接住 */}
      <mesh position={[0, TRUNK_CENTER - TRUNK_HEIGHT / 2 + 0.16, 0]}>
        <cylinderGeometry args={[0.7, 1.12, 0.5, 28, 1]} />
        <meshStandardMaterial
          color="#442a1e"
          roughness={0.9}
          metalness={0.05}
          envMapIntensity={0.5}
          emissive="#301608"
          emissiveIntensity={1.2}
        />
      </mesh>

      {/* 树根露出地面的几道须 */}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const angle = (i / 6) * Math.PI * 2 + 0.4
        return (
          <mesh
            key={i}
            position={[Math.cos(angle) * 1.15, GROUND_Y + 0.09, Math.sin(angle) * 1.15]}
            rotation={[Math.PI / 2 - 0.14, 0, -angle]}
          >
            <cylinderGeometry args={[0.07, 0.2, 1.7, 8, 1]} />
            <meshStandardMaterial color="#3a241b" roughness={0.95} metalness={0.03} />
          </mesh>
        )
      })}

      {/* 树根贴地那一圈压得更实 */}
      <mesh position={[0, GROUND_Y + 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[7.5, 7.5]} />
        <meshBasicMaterial map={coreShadowTex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
