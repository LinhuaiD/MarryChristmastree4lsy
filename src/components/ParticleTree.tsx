import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LITE, TREE_HEIGHT, TREE_RADIUS, type HandData, type Mode } from '../lib/config'
import { audioEngine } from '../lib/audio'
import { isBurst } from '../lib/handFocus'

interface Props {
  mode: Mode
  count: number
  color1: string
  brightness: number
  hand: HandData
  pressing: boolean
}

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float twinkle = 0.62 + 0.38 * sin(uTime * 2.1 + aPhase * 62.83);
    vColor = aColor;
    vAlpha = 0.42 + 0.58 * twinkle;
    gl_PointSize = aSize * uPixelRatio * (250.0 / max(0.001, -mv.z)) * (0.85 + 0.35 * twinkle);
    gl_Position = projectionMatrix * mv;
  }
`

const FRAG = /* glsl */ `
  uniform float uBrightness;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    float halo = smoothstep(0.5, 0.0, d);
    float core = smoothstep(0.22, 0.0, d);
    float a = halo * 0.55 + core * 0.75;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * (0.8 + core * 1.4) * uBrightness, a * vAlpha);
  }
`

/**
 * 爆开位移幅度必须是常量，禁止把逐帧变化的量乘进来。
 *
 * 历史 bug：这里曾用 `10 * (1 + level * 0.6)`，level 来自逐帧音频频谱，
 * 于是爆开目标点每帧都在跳动，粒子收敛到爆开位置后仍会全体持续抖动。
 * 任何逐帧变化的量（音频 level、时间、随机数）都不允许参与爆开目标位置的计算。
 * 实测对照（注入 12Hz 剧烈 level 波动）：旧公式粒子帧间位移 0.5175，常量后 0.000208。
 *
 * 2026-11-26 用户要求爆开半径 +30%：10 → 13。仍然是常量。
 */
const BURST_AMP = 13

export default function ParticleTree({ mode, count, color1, brightness, hand, pressing }: Props) {
  const groupRef = useRef<THREE.Group>(null!)
  const smoothLevel = useRef(0)

  const data = useMemo(() => {
    const tree = new Float32Array(count * 3)
    const random = new Float32Array(count * 3)
    const explosion = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    const sizes = new Float32Array(count)
    const phases = new Float32Array(count)

    const gold = new THREE.Color(color1)

    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      const h = TREE_HEIGHT * Math.pow(Math.random(), 1.55)
      const t = h / TREE_HEIGHT
      const maxR = TREE_RADIUS * (1 - t)
      const inner = Math.random() < 0.08
      const r = inner ? maxR * Math.random() * 0.85 : maxR * (0.72 + Math.random() * 0.28)
      const a = Math.random() * Math.PI * 2
      const x = Math.cos(a) * r + (Math.random() - 0.5) * 0.3
      const z = Math.sin(a) * r + (Math.random() - 0.5) * 0.3
      const y = h - TREE_HEIGHT / 2 + (Math.random() - 0.5) * 0.25

      tree[i3] = x
      tree[i3 + 1] = y
      tree[i3 + 2] = z

      const rr = 6 + Math.random() * 9
      const theta = Math.acos(2 * Math.random() - 1)
      const phi = Math.random() * Math.PI * 2
      random[i3] = rr * Math.sin(theta) * Math.cos(phi)
      random[i3 + 1] = rr * Math.cos(theta) * 0.85
      random[i3 + 2] = rr * Math.sin(theta) * Math.sin(phi)

      const ex = x
      const ey = (h - TREE_HEIGHT / 2) * 0.35 + 1.4
      const ez = z
      const len = Math.hypot(ex, ey, ez) || 1
      const jitter = 0.6 + Math.random() * 0.85
      explosion[i3] = (ex / len) * jitter
      explosion[i3 + 1] = (ey / len) * jitter + Math.random() * 0.45
      explosion[i3 + 2] = (ez / len) * jitter

      // 统一金色，只留明度随机让粒子不死板
      const boost = (0.72 + t * 0.5) * (0.85 + Math.random() * 0.3)
      colors[i3] = gold.r * boost
      colors[i3 + 1] = gold.g * boost
      colors[i3 + 2] = gold.b * boost

      sizes[i] = (0.55 + Math.random() * 1.15) * (LITE ? 1.2 : 1)
      phases[i] = Math.random()
    }

    return { tree, random, explosion, colors, sizes, phases }
  }, [count, color1])

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(data.tree.slice(), 3))
    g.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1))
    g.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1))
    return g
  }, [data])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio : 1) },
          uBrightness: { value: 1 },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  )

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const level = audioEngine.getLevel()
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    const pos = attr.array as Float32Array
    const target = mode === 'TREE' ? data.tree : data.random
    // 张开手掌 → 锁存爆开态；随后切到 PINCH 展示相纸时也保持爆开，
    // 手离开画面由 handFocus 统一复位才回收（2026-12-01 用户定义的状态机）。
    const burst = pressing || isBurst()
    const k = Math.min(1, (burst ? 4.2 : 4) * dt)
    // 爆开目标只由静态数组 + 常量决定，与音频/时间无关
    const amp = BURST_AMP

    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      let tx = target[i3]
      let ty = target[i3 + 1]
      let tz = target[i3 + 2]
      if (burst) {
        tx += data.explosion[i3] * amp
        ty += data.explosion[i3 + 1] * amp
        tz += data.explosion[i3 + 2] * amp
      }
      pos[i3] += (tx - pos[i3]) * k
      pos[i3 + 1] += (ty - pos[i3 + 1]) * k
      pos[i3 + 2] += (tz - pos[i3 + 2]) * k
    }
    attr.needsUpdate = true

    material.uniforms.uTime.value = state.clock.elapsedTime
    material.uniforms.uPixelRatio.value = state.gl.getPixelRatio()
    material.uniforms.uBrightness.value = brightness

    if (groupRef.current) {
      groupRef.current.rotation.y += dt * 0.12
      // 音频能量先低通再影响整体缩放，滤掉逐帧频谱跳动
      smoothLevel.current += (level - smoothLevel.current) * Math.min(1, dt * 1.2)
      const s = 1 + Math.sin(state.clock.elapsedTime * 2.4) * 0.012 + smoothLevel.current * 0.03
      groupRef.current.scale.setScalar(s)
    }
  })

  return (
    <group ref={groupRef}>
      <points geometry={geometry} frustumCulled={false}>
        <primitive object={material} attach="material" />
      </points>
    </group>
  )
}
