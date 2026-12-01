import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { consumeRotation, resetRotation } from '../lib/handDrag'
import { isShowing } from '../lib/handFocus'

interface Props {
  onPressChange: (pressing: boolean) => void
}

const BASE_DISTANCE = 27
const TREE_SPAN = 15
/** 鼠标拖动的阻尼：慢而顺滑，保持原有手感 */
const MOUSE_DAMPING = 0.06
/** 手势注入时的阻尼：handDrag 已把 10~15Hz 的块状增量摊平到每个渲染帧，
 *  这里用比鼠标略高的阻尼让残余更快收敛，但不像 0.2 那么激进(会把摊平后的增量
 *  又集中消化、重新产生顿挫)。damping 只影响分发速度、不改变总旋转量。 */
const HAND_DAMPING = 0.12

/** 按屏幕比例算一个「树刚好装得下」的距离，竖屏自动拉远 */
function fitDistance(width: number, height: number) {
  const aspect = Math.max(0.3, width / Math.max(1, height))
  const halfFov = (45 * Math.PI) / 180 / 2
  const needed = TREE_SPAN / (2 * Math.tan(halfFov) * aspect)
  return Math.min(56, Math.max(BASE_DISTANCE, needed))
}

export default function CameraRig({ onPressChange }: Props) {
  const { camera, gl, size } = useThree()
  const controlsRef = useRef<OrbitControls | null>(null)

  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement)
    controls.enableDamping = true
    controls.dampingFactor = MOUSE_DAMPING
    controls.enablePan = false
    controls.minDistance = 11
    controls.maxDistance = 56
    controls.minPolarAngle = Math.PI * 0.1
    controls.maxPolarAngle = Math.PI * 0.54
    controls.rotateSpeed = 0.65
    controls.zoomSpeed = 0.7
    controls.target.set(0, -0.6, 0)
    controls.update()
    controlsRef.current = controls

    const down = () => onPressChange(true)
    const up = () => onPressChange(false)
    const el = gl.domElement
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('blur', up)

    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('blur', up)
      controls.dispose()
      controlsRef.current = null
    }
  }, [camera, gl, onPressChange])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const distance = fitDistance(size.width, size.height)
    const dir = camera.position.clone().sub(controls.target)
    if (dir.lengthSq() < 0.001) dir.set(0, 0.2, 1)
    dir.normalize()
    const current = camera.position.distanceTo(controls.target)
    if (Math.abs(current - distance) < 0.5) return
    camera.position.copy(controls.target).addScaledVector(dir, distance)
    controls.update()
  }, [camera, size.width, size.height])

  useFrame(() => {
    const controls = controlsRef.current
    if (!controls) return
    // 张掌拖拽：每帧取走 handDrag 单例里累积的角度增量。
    // rotateLeft/rotateUp 是公开 API，与鼠标 _handleMouseMoveRotate 共用 _sphericalDelta，
    // enableDamping 会把增量平滑分发，所以 10~15Hz 的推理帧也不会一跳一跳。
    // 注意：这两个方法内部已各自调用 update()，故有增量时不再额外 update，
    // 否则一帧内多次应用 damping 会让转动速度翻倍。
    const { yaw, pitch } = consumeRotation()
    // 拍立得展示态：丢弃残留的手势旋转增量，粒子/视角跟随树默认旋转，不跟手移动
    if (isShowing()) {
      resetRotation()
      controls.dampingFactor = MOUSE_DAMPING
      controls.update()
      return
    }
    if (yaw || pitch) {
      // 手势帧：提高阻尼让低频增量快速到位（跟手），rotateLeft/rotateUp 内部各自 update()
      controls.dampingFactor = HAND_DAMPING
      if (yaw) controls.rotateLeft(yaw)
      if (pitch) controls.rotateUp(pitch)
    } else {
      // 无手势增量：恢复鼠标阻尼，让鼠标拖动仍保持原有顺滑手感
      controls.dampingFactor = MOUSE_DAMPING
      controls.update()
    }
  })

  return null
}
