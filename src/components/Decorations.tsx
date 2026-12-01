import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { TREE_HEIGHT, TREE_RADIUS, type Mode } from '../lib/config'
import { audioEngine } from '../lib/audio'

interface Props {
  mode: Mode
  boxCount: number
  bellCount: number
  boxColor1: string
  boxColor2: string
  bellColor: string
}

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _spinQ = new THREE.Quaternion()
const _boxQ = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()

function coneSample(tMin = 0, tMax = 1) {
  const h = TREE_HEIGHT * (tMin + Math.random() * (tMax - tMin))
  const t = h / TREE_HEIGHT
  const maxR = TREE_RADIUS * (1 - t)
  const a = Math.random() * Math.PI * 2
  const r = maxR * (0.9 + Math.random() * 0.12)
  return {
    x: Math.cos(a) * r,
    y: h - TREE_HEIGHT / 2,
    z: Math.sin(a) * r,
    t,
  }
}

export default function Decorations({ mode, boxCount, bellCount, boxColor1, boxColor2, bellColor }: Props) {
  const groupRef = useRef<THREE.Group>(null!)
  const boxMesh = useRef<THREE.InstancedMesh>(null!)
  const ribbonMeshA = useRef<THREE.InstancedMesh>(null!)
  const ribbonMeshB = useRef<THREE.InstancedMesh>(null!)
  const bellMesh = useRef<THREE.InstancedMesh>(null!)
  const smoothLevel = useRef(0)

  const boxes = useMemo(() => {
    const c1 = new THREE.Color(boxColor1)
    const c2 = new THREE.Color(boxColor2)
    return Array.from({ length: boxCount }, () => {
      const p = coneSample(0.02, 0.94)
      // 每个礼盒一条随机单位旋转轴 + 独立角速度（含正反方向），互不雷同
      const u = Math.random() * 2 - 1
      const a = Math.random() * Math.PI * 2
      const rr = Math.sqrt(Math.max(0, 1 - u * u))
      return {
        pos: new THREE.Vector3(p.x, p.y, p.z),
        quat: new THREE.Quaternion().setFromEuler(
          new THREE.Euler(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.5),
        ),
        spinAxis: new THREE.Vector3(rr * Math.cos(a), u, rr * Math.sin(a)),
        spinSpeed: (0.12 + Math.random() * 0.3) * (Math.random() < 0.5 ? -1 : 1),
        spinPhase: Math.random() * Math.PI * 2,
        scale: 0.2 + Math.random() * 0.26,
        color: Math.random() < 0.5 ? c1 : c2,
        phase: Math.random() * Math.PI * 2,
      }
    })
  }, [boxCount, boxColor1, boxColor2])

  const bells = useMemo(() => {
    const base = new THREE.Color(bellColor)
    const ice = new THREE.Color('#cfe8ff')
    const coral = new THREE.Color('#ff8a94')
    return Array.from({ length: bellCount }, () => {
      const p = coneSample(0.03, 0.97)
      const roll = Math.random()
      return {
        pos: new THREE.Vector3(p.x, p.y, p.z),
        scale: 0.075 + Math.random() * 0.095,
        color: roll < 0.6 ? base : roll < 0.82 ? coral : ice,
        phase: Math.random() * Math.PI * 2,
      }
    })
  }, [bellCount, bellColor])

  useEffect(() => {
    if (!boxMesh.current || !ribbonMeshA.current || !ribbonMeshB.current) return
    boxes.forEach((b, i) => {
      _v.copy(b.pos)
      _s.setScalar(b.scale)
      _m.compose(_v, b.quat, _s)
      boxMesh.current.setMatrixAt(i, _m)
      ribbonMeshA.current.setMatrixAt(i, _m)
      ribbonMeshB.current.setMatrixAt(i, _m)
      boxMesh.current.setColorAt(i, b.color)
    })
    boxMesh.current.instanceMatrix.needsUpdate = true
    ribbonMeshA.current.instanceMatrix.needsUpdate = true
    ribbonMeshB.current.instanceMatrix.needsUpdate = true
    if (boxMesh.current.instanceColor) {
      boxMesh.current.instanceColor.needsUpdate = true
      ;(boxMesh.current.material as THREE.Material).needsUpdate = true
    }
  }, [boxes])

  useEffect(() => {
    if (!bellMesh.current) return
    bells.forEach((b, i) => {
      _v.copy(b.pos)
      _q.identity()
      _s.setScalar(b.scale)
      _m.compose(_v, _q, _s)
      bellMesh.current.setMatrixAt(i, _m)
      bellMesh.current.setColorAt(i, b.color)
    })
    bellMesh.current.instanceMatrix.needsUpdate = true
    if (bellMesh.current.instanceColor) {
      bellMesh.current.instanceColor.needsUpdate = true
      ;(bellMesh.current.material as THREE.Material).needsUpdate = true
    }
  }, [bells])

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    // 音频能量低通：只保留缓慢起伏，避免逐帧频谱让整组装饰物一起抖动
    smoothLevel.current += (audioEngine.getLevel() - smoothLevel.current) * Math.min(1, dt * 1.2)
    const level = smoothLevel.current

    if (groupRef.current) {
      groupRef.current.rotation.y += dt * 0.12
      // 漂浮模式下装饰物淡出，只留粒子星海
      const target = mode === 'FLOAT' ? 0.0001 : 1
      const next = groupRef.current.scale.x + (target - groupRef.current.scale.x) * 0.08
      groupRef.current.scale.setScalar(next)
      groupRef.current.visible = next > 0.01
    }

    if (boxMesh.current) {
      boxes.forEach((b, i) => {
        const pulse = 1 + Math.sin(t * 2.4 + b.phase) * 0.07 + level * 0.28
        // 绕各自的随机轴缓慢旋转，再叠加初始朝向；三条 mesh 共用同一矩阵保持礼盒不散架
        _spinQ.setFromAxisAngle(b.spinAxis, b.spinPhase + t * b.spinSpeed)
        _boxQ.copy(_spinQ).multiply(b.quat)
        _v.copy(b.pos)
        _s.setScalar(b.scale * pulse)
        _m.compose(_v, _boxQ, _s)
        boxMesh.current.setMatrixAt(i, _m)
        ribbonMeshA.current.setMatrixAt(i, _m)
        ribbonMeshB.current.setMatrixAt(i, _m)
      })
      boxMesh.current.instanceMatrix.needsUpdate = true
      ribbonMeshA.current.instanceMatrix.needsUpdate = true
      ribbonMeshB.current.instanceMatrix.needsUpdate = true
    }

    if (bellMesh.current) {
      _q.identity()
      bells.forEach((b, i) => {
        const pulse = 1 + Math.sin(t * 3.1 + b.phase) * 0.12 + level * 0.45
        _v.copy(b.pos)
        _s.setScalar(b.scale * pulse)
        _m.compose(_v, _q, _s)
        bellMesh.current.setMatrixAt(i, _m)
      })
      bellMesh.current.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group ref={groupRef}>
      <instancedMesh
        key={`box-${boxCount}-${boxColor1}-${boxColor2}`}
        ref={boxMesh}
        args={[undefined as any, undefined as any, Math.max(1, boxCount)]}
        castShadow={false}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        {/* 彩色光泽包装纸：薄膜干涉 + 清漆层，让红/绿礼盒随视角泛出彩虹反光 */}
        <meshPhysicalMaterial
          metalness={0.45}
          roughness={0.3}
          clearcoat={1}
          clearcoatRoughness={0.16}
          iridescence={1}
          iridescenceIOR={1.35}
          iridescenceThicknessRange={[120, 620]}
          envMapIntensity={1.3}
        />
      </instancedMesh>

      <instancedMesh
        key={`ra-${boxCount}`}
        ref={ribbonMeshA}
        args={[undefined as any, undefined as any, Math.max(1, boxCount)]}
        frustumCulled={false}
      >
        <boxGeometry args={[1.05, 0.12, 0.12]} />
        <meshStandardMaterial color="#f6d77a" metalness={0.88} roughness={0.22} emissive="#7a5a12" emissiveIntensity={0.45} />
      </instancedMesh>

      <instancedMesh
        key={`rb-${boxCount}`}
        ref={ribbonMeshB}
        args={[undefined as any, undefined as any, Math.max(1, boxCount)]}
        frustumCulled={false}
      >
        <boxGeometry args={[0.12, 0.12, 1.05]} />
        <meshStandardMaterial color="#f6d77a" metalness={0.88} roughness={0.22} emissive="#7a5a12" emissiveIntensity={0.45} />
      </instancedMesh>

      <instancedMesh
        key={`bell-${bellCount}-${bellColor}`}
        ref={bellMesh}
        args={[undefined as any, undefined as any, Math.max(1, bellCount)]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 18, 18]} />
        {/* 彩球：高金属度 + 薄膜干涉，像镀了彩膜的圣诞球 */}
        <meshPhysicalMaterial
          metalness={0.85}
          roughness={0.14}
          clearcoat={1}
          clearcoatRoughness={0.08}
          iridescence={0.85}
          iridescenceIOR={1.5}
          iridescenceThicknessRange={[180, 860]}
          envMapIntensity={1.6}
          emissive="#301a06"
          emissiveIntensity={0.6}
        />
      </instancedMesh>

    </group>
  )
}
