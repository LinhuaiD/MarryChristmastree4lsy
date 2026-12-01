import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { HandData, PhotoItem } from '../lib/config'

interface Props {
  photos: PhotoItem[]
  hand: HandData
  pointer: { x: number; y: number }
  onHoverChange?: (hovering: boolean) => void
}

interface Pose {
  pos: THREE.Vector3
  quat: THREE.Quaternion
  scale: number
}

const WIDTH = 3.4
const FOCUS_DISTANCE = 5.2
const FOCUS_SCALE = 1.12

function hash01(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

export default function PhotoWall({ photos, hand, pointer, onHoverChange }: Props) {
  const camera = useThree((s) => s.camera)
  const [textures, setTextures] = useState<Record<string, THREE.Texture>>({})
  const groups = useRef<(THREE.Group | null)[]>([])
  const planes = useRef<(THREE.Mesh | null)[]>([])
  const poses = useRef<Map<string, Pose>>(new Map())
  const focused = useRef(-1)
  const pinchLatch = useRef(false)
  const cycle = useRef(0)
  const hovered = useRef(-1)
  const lastHover = useRef(false)

  const layout = useMemo(() => {
    const count = photos.length
    const radius = 8.8 + Math.min(6, count * 0.2)
    return photos.map((p, i) => {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.35
      const h = 3 + hash01(i + 1) * 5.6
      return {
        id: p.id,
        position: new THREE.Vector3(Math.cos(angle) * radius, h, Math.sin(angle) * radius),
        rotationY: Math.PI / 2 - angle,
        tilt: (hash01(i + 7) - 0.5) * 0.22,
      }
    })
  }, [photos])

  useEffect(() => {
    const loader = new THREE.TextureLoader()
    let cancelled = false
    photos.forEach((p) => {
      if (textures[p.id]) return
      loader.load(
        p.url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = 4
          tex.needsUpdate = true
          setTextures((prev) => (prev[p.id] ? prev : { ...prev, [p.id]: tex }))
        },
        undefined,
        () => {
          console.warn('[photo] texture load failed', p.name || p.id)
        },
      )
    })
    return () => {
      cancelled = true
    }
  }, [photos])

  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const pointerVec = useMemo(() => new THREE.Vector2(), [])
  const tmp = useMemo(
    () => ({
      dir: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      color: new THREE.Color(),
    }),
    [],
  )

  useFrame(() => {
    const count = photos.length
    if (!count) return

    const pinching = hand.gesture === 'PINCH'
    if (pinching && !pinchLatch.current) {
      focused.current = cycle.current % count
      cycle.current = (cycle.current + 1) % Math.max(1, count)
    }
    if (!pinching && focused.current >= 0) {
      focused.current = -1
    }
    pinchLatch.current = pinching

    if (hand.isPresent) {
      pointerVec.set(hand.x * 2 - 1, -(hand.y * 2) + 1)
    } else {
      pointerVec.set(pointer.x, pointer.y)
    }
    raycaster.setFromCamera(pointerVec, camera)
    const targets = planes.current.filter(Boolean) as THREE.Mesh[]
    const hits = targets.length ? raycaster.intersectObjects(targets, false) : []
    const nextHover = hits.length ? (hits[0].object.userData.index as number) : -1
    hovered.current = nextHover
    const hovering = nextHover >= 0
    if (hovering !== lastHover.current) {
      lastHover.current = hovering
      onHoverChange?.(hovering)
    }

    layout.forEach((item, i) => {
      const group = groups.current[i]
      if (!group) return

      let pose = poses.current.get(item.id)
      if (!pose) {
        pose = {
          pos: item.position.clone(),
          quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(item.tilt, item.rotationY, 0)),
          scale: 1,
        }
        poses.current.set(item.id, pose)
      }

      let targetScale = 1
      let targetPos = item.position

      if (focused.current === i) {
        camera.getWorldDirection(tmp.dir)
        tmp.targetPos.copy(camera.position).addScaledVector(tmp.dir, FOCUS_DISTANCE)
        targetPos = tmp.targetPos
        targetScale = FOCUS_SCALE
      } else if (hovered.current === i && focused.current < 0) {
        targetScale = 1.08
      }

      const k = 0.12
      pose.pos.lerp(targetPos, k)
      // 照片始终朝相机，避免侧对时只剩一条边
      pose.quat.slerp(camera.quaternion, k)
      pose.scale += (targetScale - pose.scale) * k

      group.position.copy(pose.pos)
      group.quaternion.copy(pose.quat)
      group.scale.setScalar(pose.scale)

      const plane = planes.current[i]
      if (plane) {
        const mat = plane.material as THREE.MeshBasicMaterial
        const dim = focused.current >= 0 && focused.current !== i ? 0.32 : 1
        const level = (hovered.current === i ? 1.12 : 1) * dim
        tmp.color.setRGB(level, level, level)
        mat.color.lerp(tmp.color, 0.1)
      }
    })
  })

  if (!photos.length) return null

  return (
    <group>
      {layout.map((item, i) => {
        const tex = textures[item.id]
        const image = tex?.image as { width?: number; height?: number } | undefined
        const aspect = image?.width && image?.height ? image.width / image.height : 1.4
        const height = THREE.MathUtils.clamp(WIDTH / aspect, 1.6, 4.2)
        return (
          <group
            key={item.id}
            ref={(el) => {
              groups.current[i] = el
            }}
            position={item.position}
            rotation={[item.tilt, item.rotationY, 0]}
          >
            <mesh position={[0, 0, -0.03]}>
              <planeGeometry args={[WIDTH + 0.14, height + 0.14]} />
              <meshBasicMaterial color="#c9a35a" transparent opacity={0.55} />
            </mesh>
            <mesh
              ref={(el) => {
                planes.current[i] = el
                if (el) el.userData.index = i
              }}
            >
              <planeGeometry args={[WIDTH, height]} />
              {tex ? (
                <meshBasicMaterial
                  key={tex.uuid}
                  map={tex}
                  toneMapped={false}
                  transparent={false}
                  side={THREE.DoubleSide}
                />
              ) : (
                <meshBasicMaterial
                  key="placeholder"
                  color="#0d1424"
                  transparent
                  opacity={0.7}
                  side={THREE.DoubleSide}
                />
              )}
            </mesh>
          </group>
        )
      })}
    </group>
  )
}
