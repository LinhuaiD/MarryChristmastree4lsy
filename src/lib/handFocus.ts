/**
 * OK 手势展示相纸 + 粒子爆开锁存 —— 命令式单例状态机（2026-11-30 新增，12-01 改为状态机）。
 *
 * 为什么不进 React state：
 * MediaPipe 推理只有 10~15Hz，把状态塞进 App 的 state 会让整棵 r3f 树
 * 每次推理都 reconcile（之前手势卡顿的次要放大器）。与 handDrag 同理，
 * HandOverlay 在 onResults 里推进状态，ParticleTree / CameraRig / PolaroidFrames
 * 在 useFrame 里读取，全程零 React 重渲染。
 *
 * 状态机（用户 12-01 定义）：
 *   默认态      ：burstLatch=false，focus=-1 → 粒子正常、拍立得环绕
 *   张掌 OPEN   ：burstLatch=true 锁存爆开，focus 不变（不触发展示）；此时仍可五指尖拖动转视角
 *   爆开态捏合  ：PINCH 上升沿 → focus 0..6 循环，进入展示态；展示态禁用拖拽
 *   展示态握拳  ：FIST → 从展示过渡回默认态（粒子回收、相纸恢复环绕，12-01 用户新增）
 *   手离开画面  ：全部复位 → 回默认态
 *
 * 关键点：粒子爆开必须是「锁存」而非直接跟随 gesture==='OPEN'，
 * 否则张掌紧接着捏合（OPEN→PINCH）时粒子会立刻回收，没法在爆开态下展示相纸。
 */

/** 相纸数量固定 7 张 */
const FRAME_COUNT = 7

/** -1 = 未展示（环绕）；0~6 = 正在展示对应编号的相纸 */
let focusIndex = -1
/** 张掌后置 true 并锁存，手离开画面才复位 */
let burstLatch = false

/** 张掌：锁存爆开态，但不动聚焦（张开手掌只触发粒子爆开） */
export function setBurst(): void {
  burstLatch = true
}

/** 爆开态下 PINCH 上升沿：展示下一张，7 张循环；非爆开态忽略 */
export function advanceFocus(): void {
  if (!burstLatch) return
  focusIndex = (focusIndex + 1) % FRAME_COUNT
}

/** 手离开画面 / 引擎卸载：整体复位回默认态 */
export function resetFocus(): void {
  focusIndex = -1
  burstLatch = false
}

/**
 * 展示态下握拳：从照片放大展示平滑过渡回默认态（2026-12-01 用户新增）。
 * 只在 isShowing() 为真时生效——默认态/仅爆开未展示时握拳不做任何事
 * （避免握拳在默认态把还没开始的爆开锁存清掉，或误触其他状态）。
 * 复位 focus + burst 后，PolaroidFrames 的 lerp/slerp 会让相纸飞回环绕位，
 * ParticleTree 让粒子收回树形，都是组件里已有的平滑过渡，无需额外动画。
 */
export function resetFromFist(): void {
  if (focusIndex < 0) return
  focusIndex = -1
  burstLatch = false
}

/** 粒子是否应保持爆开（锁存值） */
export function isBurst(): boolean {
  return burstLatch
}

/** 是否处于相纸展示态（用于禁用五指尖拖拽） */
export function isShowing(): boolean {
  return focusIndex >= 0
}

/** PolaroidFrames 每帧读取：-1 环绕，0~6 聚焦展示 */
export function getFocusIndex(): number {
  return focusIndex
}
