import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SNOW_BRIGHTNESS, SNOW_COUNT } from '../lib/config'

function makeDotTexture() {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(220,238,255,0.6)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export default function Snow() {
  const count = SNOW_COUNT
  const pointsRef = useRef<THREE.Points>(null!)
  const texture = useMemo(() => makeDotTexture(), [])

  const state = useMemo(() => {
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    const phases = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      positions[i3] = (Math.random() - 0.5) * 44
      positions[i3 + 1] = (Math.random() - 0.5) * 34
      positions[i3 + 2] = (Math.random() - 0.5) * 44
      speeds[i] = 0.5 + Math.random() * 1.1
      phases[i] = Math.random() * Math.PI * 2
    }
    return { positions, speeds, phases }
  }, [count])

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(state.positions.slice(), 3))
    return g
  }, [state])

  useEffect(() => () => {
    geometry.dispose()
    texture.dispose()
  }, [geometry, texture])

  useFrame((frame, delta) => {
    const dt = Math.min(delta, 0.05)
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    const pos = attr.array as Float32Array
    const t = frame.clock.elapsedTime
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      pos[i3 + 1] -= state.speeds[i] * dt
      pos[i3] += Math.sin(t * 0.6 + state.phases[i]) * dt * 0.35
      if (pos[i3 + 1] < -17) {
        pos[i3 + 1] = 17
        pos[i3] = (Math.random() - 0.5) * 44
        pos[i3 + 2] = (Math.random() - 0.5) * 44
      }
    }
    attr.needsUpdate = true
  })

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        size={0.13}
        map={texture}
        transparent
        opacity={Math.min(1, 0.55 * SNOW_BRIGHTNESS)}
        depthWrite={false}
        sizeAttenuation
        blending={THREE.AdditiveBlending}
        color="#dcefff"
      />
    </points>
  )
}
