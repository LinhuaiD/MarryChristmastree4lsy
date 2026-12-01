import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LITE, TREE_HEIGHT, TREE_RADIUS, type Mode } from '../lib/config'
import { makeRadialTexture } from '../lib/textures'

interface Props {
  mode: Mode
  /** 灯泡亮度倍率，1 = 原始亮度 */
  brightness: number
}

/** 灯串主色：暖白偏金，占八成，对应截图里那串小灯泡 */
const WARM = ['#fff6df', '#ffeec8', '#ffe2ad']
/** 点缀色：蓝、粉、薄荷青、浅红 */
const COOL = ['#7ec8ff', '#ff9ec4', '#a6f2e2', '#ff8a8a']

/** 绕树盘旋的圈数 */
const TURNS = 8.2

/**
 * 圈间距缓动：越往下越宽、越往上越密，不再是等距。
 * f(t) = (1 - w) * t + w * (1 - (1 - t)^p)，满足 f(0)=0、f(1)=1
 * 导数 f'(t) = (1 - w) + w*p*(1-t)^(p-1)
 *   t=0（树根）最大 → 相邻圈垂直距离最宽
 *   t=1（树顶）最小 → 相邻圈垂直距离最窄
 * 保底项 (1 - w) 让顶部不会收缩到 0、挤成一点。
 */
const SPACING_WARP = 0.6
const SPACING_POW = 2.6

/**
 * 灯珠数量。LITE 原来只有 200 颗 → 每圈 24 颗，底部一圈周长近 39 世界单位，
 * 相邻灯珠隔了 1.5 以上，灯带断成散点；提到 280（每圈 34 颗）才连得起来。
 */
const COUNT = LITE ? 280 : 420

/**
 * 辉光晕直径系数：按「同一圈上相邻灯珠的间距」来定。
 * 间距大的地方（底部）光晕画大一点，光晕彼此重叠 → 灯带连成一条，而不是一堆孤立小点。
 * 这是 LITE 档没有 Bloom 时的替代方案。
 */
const GLOW_SPREAD = 1.35
const GLOW_MIN = 0.26
const GLOW_MAX = 1.2

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const _c = new THREE.Color()

export default function Lights({ mode, brightness }: Props) {
  const groupRef = useRef<THREE.Group>(null!)
  const meshRef = useRef<THREE.InstancedMesh>(null!)
  const materialRef = useRef<THREE.MeshBasicMaterial>(null)
  const haloRef = useRef<THREE.Points>(null!)
  /** three 编译完材质后会把 shader 对象传进来，拿到它才能每帧改 uniform */
  const haloShaderRef = useRef<{ uniforms: Record<string, { value: number }> } | null>(null)

  const data = useMemo(() => {
    const n = COUNT
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    const haloCol = new Float32Array(n * 3)
    const scl = new Float32Array(n)
    const phase = new Float32Array(n)
    const glow = new Float32Array(n)
    const warm = WARM.map((c) => new THREE.Color(c))
    const cool = COOL.map((c) => new THREE.Color(c))
    /** 每圈灯珠数：按 t 等分，所以每一圈颗数相同 */
    const perTurn = n / TURNS

    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1)
      // 垂直方向非线性取样：树根圈距宽、树顶圈距窄
      const yWarp = (1 - SPACING_WARP) * t + SPACING_WARP * (1 - Math.pow(1 - t, SPACING_POW))
      const y = -TREE_HEIGHT / 2 + 0.4 + yWarp * (TREE_HEIGHT - 1)
      const hNorm = (y + TREE_HEIGHT / 2) / TREE_HEIGHT
      // 半径贴着圆锥面走，略外扩一点，避免被粒子完全盖住
      const radius = TREE_RADIUS * (1 - hNorm) * 1.04
      const a = t * TURNS * Math.PI * 2

      pos[i * 3] = Math.cos(a) * radius
      pos[i * 3 + 1] = y
      pos[i * 3 + 2] = Math.sin(a) * radius

      const c = Math.random() < 0.2 ? cool[(Math.random() * cool.length) | 0] : warm[(Math.random() * warm.length) | 0]
      col[i * 3] = c.r
      col[i * 3 + 1] = c.g
      col[i * 3 + 2] = c.b
      haloCol[i * 3] = c.r
      haloCol[i * 3 + 1] = c.g
      haloCol[i * 3 + 2] = c.b

      // 灯珠本体：底部略大一点，视觉上更压得住空旷的树冠
      scl[i] = (0.095 + Math.random() * 0.05) * (0.95 + 0.12 * (1 - hNorm))
      // 每颗灯珠独立相位：闪烁不同步，才像一串真的彩灯
      phase[i] = Math.random() * Math.PI * 2
      // 本圈相邻灯珠的实际间距 → 决定辉光直径
      const gap = (Math.PI * 2 * radius) / perTurn
      glow[i] = Math.min(GLOW_MAX, Math.max(GLOW_MIN, gap * GLOW_SPREAD))
    }
    return { n, pos, col, haloCol, scl, phase, glow }
  }, [])

  /** 辉光贴图：中心实、边缘散，配合加性混合做柔光 */
  const glowTex = useMemo(
    () =>
      makeRadialTexture([
        [0, 'rgba(255,255,255,0.72)'],
        [0.16, 'rgba(255,255,255,0.4)'],
        [0.42, 'rgba(255,255,255,0.13)'],
        [0.72, 'rgba(255,255,255,0.03)'],
        [1, 'rgba(255,255,255,0)'],
      ]),
    [],
  )

  /** 辉光点云：每颗灯珠一个软光斑，尺寸按世界单位算（aSize 即直径） */
  const halo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(data.pos.slice(), 3))
    g.setAttribute('color', new THREE.BufferAttribute(data.haloCol.slice(), 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(data.glow.slice(), 1))
    return g
  }, [data])

  const haloMat = useMemo(() => {
    const m = new THREE.PointsMaterial({
      map: glowTex,
      size: 1,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      vertexColors: true,
      sizeAttenuation: false,
    })
    // three 自带的 point 尺寸是按 canvas 高度算的，跟世界单位对不上，
    // 这里自己算：设备像素 = 世界直径 * (绘制缓冲高/2) / (深度 * tan(fov/2))
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uPixelScale = { value: 600 }
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aSize;\nuniform float uPixelScale;',
        )
        .replace(
          'gl_PointSize = size;',
          'gl_PointSize = aSize * uPixelScale / max(0.001, -mvPosition.z);',
        )
      haloShaderRef.current = shader as unknown as { uniforms: Record<string, { value: number }> }
    }
    return m
  }, [glowTex])

  useEffect(() => {
    if (!meshRef.current) return
    const tmp = new THREE.Color()
    for (let i = 0; i < data.n; i++) {
      const i3 = i * 3
      _v.set(data.pos[i3], data.pos[i3 + 1], data.pos[i3 + 2])
      _q.identity()
      _s.setScalar(data.scl[i])
      _m.compose(_v, _q, _s)
      meshRef.current.setMatrixAt(i, _m)
      tmp.setRGB(data.col[i3], data.col[i3 + 1], data.col[i3 + 2])
      meshRef.current.setColorAt(i, tmp)
    }
    meshRef.current.instanceMatrix.needsUpdate = true
    if (meshRef.current.instanceColor) {
      meshRef.current.instanceColor.needsUpdate = true
      ;(meshRef.current.material as THREE.Material).needsUpdate = true
    }
  }, [data])

  useEffect(() => {
    return () => {
      halo.dispose()
      glowTex.dispose()
      haloMat.dispose()
    }
  }, [halo, glowTex, haloMat])

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    const mesh = meshRef.current
    const haloAttr =
      LITE && haloRef.current
        ? (haloRef.current.geometry.getAttribute('color') as THREE.BufferAttribute)
        : null

    // 每颗灯珠按自己的相位闪：只改颜色和大小，位置一律不动（避免出现粒子那种集体抖动）
    if (mesh) {
      for (let i = 0; i < data.n; i++) {
        const i3 = i * 3
        const tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 + data.phase[i]))
        // 亮度倍率同时作用于灯珠本体和辉光晕，两者必须同步，否则调暗会出现「暗珠亮晕」
        const k = tw * brightness
        _c.setRGB(data.col[i3] * k, data.col[i3 + 1] * k, data.col[i3 + 2] * k)
        mesh.setColorAt(i, _c)
        if (haloAttr) {
          haloAttr.array[i3] = data.haloCol[i3] * k
          haloAttr.array[i3 + 1] = data.haloCol[i3 + 1] * k
          haloAttr.array[i3 + 2] = data.haloCol[i3 + 2] * k
        }
        const s = data.scl[i] * (0.9 + 0.18 * tw)
        _v.set(data.pos[i3], data.pos[i3 + 1], data.pos[i3 + 2])
        _s.setScalar(s)
        _m.compose(_v, _q, _s)
        mesh.setMatrixAt(i, _m)
      }
      mesh.instanceColor!.needsUpdate = true
      mesh.instanceMatrix.needsUpdate = true
      if (haloAttr) haloAttr.needsUpdate = true
    }

    // 整串灯缓慢呼吸，模拟彩灯电流的轻微起伏
    if (materialRef.current) {
      materialRef.current.color.setScalar(0.92 + 0.08 * Math.sin(t * 1.35))
    }

    // 辉光尺寸换算：世界直径 → 设备像素，随视口高度和 fov 变
    if (haloShaderRef.current) {
      const cam = state.camera as THREE.PerspectiveCamera
      const devHeight = state.size.height * state.viewport.dpr
      const tanHalf = Math.tan((cam.fov * Math.PI) / 180 / 2)
      haloShaderRef.current.uniforms.uPixelScale.value = (devHeight * 0.5) / Math.max(0.01, tanHalf)
    }

    if (groupRef.current) {
      groupRef.current.rotation.y += dt * 0.12
      const target = mode === 'FLOAT' ? 0.0001 : 1
      const next = groupRef.current.scale.x + (target - groupRef.current.scale.x) * 0.08
      groupRef.current.scale.setScalar(next)
      groupRef.current.visible = next > 0.01
    }
  })

  return (
    <group ref={groupRef}>
      <instancedMesh ref={meshRef} args={[undefined as any, undefined as any, data.n]} frustumCulled={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial ref={materialRef} toneMapped={false} />
      </instancedMesh>

      {/* 辉光点云：桌面端有 Bloom，不需要这层；LITE 靠它把灯珠揉成灯带 */}
      <points ref={haloRef} geometry={halo} material={haloMat} frustumCulled={false} visible={LITE} />
    </group>
  )
}
