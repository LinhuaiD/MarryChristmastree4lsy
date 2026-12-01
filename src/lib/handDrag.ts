/**
 * 张掌拖拽转视角 —— 命令式数据通道（2026-11-27 新增）。
 *
 * 为什么不放 React state：
 * MediaPipe 推理只有 10~15Hz，把手势位移塞进 App 的 hand state 会让整棵 r3f 树
 * 每次推理都 reconcile —— 这正是之前手势卡顿的次要放大器（已专门做过 emit 去重）。
 * 这里用模块级单例：HandOverlay 在 onResults 里 push 角度增量，
 * CameraRig 在 useFrame 里 consume 一次性取走，全程零 React 重渲染。
 *
 * 为什么直接调 OrbitControls.rotateLeft/rotateUp：
 * 这两个公开方法与鼠标拖动 _handleMouseMoveRotate 走的是同一条 _sphericalDelta 通路，
 * 且 enableDamping 会把每次注入的增量按 0.06/(1-0.94) 平滑分发到 60fps，
 * 总旋转量守恒、低频推理帧也不会一跳一跳 —— 手感等同鼠标按住拖动。
 *
 * 红线：本模块只影响相机方位角/俯仰角，绝不参与粒子爆开目标位置计算
 * （BURST_AMP 仍是常量，粒子不抖约定不受影响）。
 */

/** MediaPipe Hands 的五个指尖 landmark 索引：拇指、食指、中指、无名指、小指 */
export const FINGERTIP_IDS = [4, 8, 12, 16, 20] as const

/** 归一化位移 → 弧度。0.3 屏宽的手势约转 1.08rad ≈ 62°（2026-11-28 用户要求"关联度更高、移动距离更多"，从 2.4 调大） */
const DRAG_GAIN = 3.6
/** 垂直方向也一并调大，斜向移动时转角更贴合手的斜向轨迹（polar angle 本身有 min/max clamp） */
const VERTICAL_GAIN = 3.0
/** 小于这个归一化位移视为 landmark 静止抖动，忽略（防视角缓慢漂移） */
const DEAD_ZONE = 0.004
/** 单帧位移超过这个值视为手刚入画 / 重检测 / 丢帧累积，整帧丢弃不注入。
 *  注意：推理只有 10~15Hz，手挥快时帧间位移很容易超过旧值 0.12 而被整帧丢弃，
 *  导致"越使劲挥越不转"。放宽到 0.35，正常快挥都能保留；真正的重检测大跳变才丢弃。 */
const MAX_STEP = 0.35
/** 软限幅：超过此位移不再等比放大，按 0.14/len 压缩，避免单次注入角度过大产生突跳。
 *  与 MAX_STEP 的区别：MAX_STEP 是"丢弃"，这个是"限幅但仍注入"——保证快挥也跟手。 */
const SOFT_LIMIT = 0.14
/** 五个指尖里至少要有这个比例与整体位移同向，才认定为「整体平移」。
 *  用于抑制张掌状态下单纯张合手指（指尖呈辐射状、方向发散）造成的误转。 */
const MIN_AGREEMENT = 0.6

export interface TipPoint {
  x: number
  y: number
}

export interface TipDelta {
  dx: number
  dy: number
  /** 0~1，五个指尖中与整体位移同向的比例 */
  agreement: number
}

export interface Rotation {
  yaw: number
  pitch: number
}

/** 读取五个指尖并镜像 x（预览画面是 scaleX(-1) 的，镜像后正向 = 用户看到的方向） */
export function readTips(lm: readonly TipPoint[]): TipPoint[] {
  return FINGERTIP_IDS.map((i) => ({ x: 1 - lm[i].x, y: lm[i].y }))
}

/** 五个指尖各自位移 → 平均位移 + 方向一致性 */
export function diffTips(tips: readonly TipPoint[], prev: readonly TipPoint[]): TipDelta {
  const n = FINGERTIP_IDS.length
  let dx = 0
  let dy = 0
  const parts: { dx: number; dy: number }[] = []
  for (let i = 0; i < n; i += 1) {
    const vx = tips[i].x - prev[i].x
    const vy = tips[i].y - prev[i].y
    parts.push({ dx: vx, dy: vy })
    dx += vx
    dy += vy
  }
  dx /= n
  dy /= n
  const len = Math.hypot(dx, dy)
  let same = 0
  if (len > 1e-6) {
    for (const p of parts) {
      // 与整体位移向量点积为正 = 同向
      if ((p.dx * dx + p.dy * dy) / len > 0) same += 1
    }
  }
  return { dx, dy, agreement: same / n }
}

/** 门槛判定 + 映射成注入角度；返回 null 表示这一帧不转 */
export function toRotation(d: TipDelta): Rotation | null {
  const len = Math.hypot(d.dx, d.dy)
  if (len < DEAD_ZONE || len > MAX_STEP || d.agreement < MIN_AGREEMENT) return null
  // 软限幅：超过 SOFT_LIMIT 的位移等比压缩后再映射，既保留快挥的转动，又不产生单次突跳
  const scale = len > SOFT_LIMIT ? SOFT_LIMIT / len : 1
  return { yaw: d.dx * scale * DRAG_GAIN, pitch: d.dy * scale * VERTICAL_GAIN }
}

// —— 单例通道（模块级可变对象，不是 React state） ——
const pending: Rotation = { yaw: 0, pitch: 0 }

/**
 * 每帧只消费 pending 的这个比例，而不是一次全取走。
 * 背景：手势推理只有 10~15Hz（每 66~100ms 来一块增量），而渲染是 60fps。
 * 若每次推理都把整块增量一次性注入，OrbitControls 会在几帧内集中转完、随后静止，
 * 表现为"一顿一顿"的卡顿。摊平后每帧注入均匀、总旋转量守恒、也不增加滞后
 * （稳态下 pending 约等于一块增量，每帧消费量正好等于推理注入速率）。
 * 0.2 ≈ 每 5 帧摊完一块，介于桌面 66ms(4帧) 与 LITE 100ms(6帧) 之间。
 */
const CONSUME_FRACTION = 0.2
/** 残值小于此阈值就清零，避免指数衰减留下永远转不完的极小量 */
const EPS = 1e-4

export function pushRotation(r: Rotation): void {
  pending.yaw += r.yaw
  pending.pitch += r.pitch
}

/** 每个渲染帧消费一小份（摊平推理的块状增量），不是取走清零。
 *  CameraRig 每帧调用一次。 */
export function consumeRotation(): Rotation {
  const out = { yaw: pending.yaw * CONSUME_FRACTION, pitch: pending.pitch * CONSUME_FRACTION }
  pending.yaw *= 1 - CONSUME_FRACTION
  pending.pitch *= 1 - CONSUME_FRACTION
  if (Math.abs(pending.yaw) < EPS) pending.yaw = 0
  if (Math.abs(pending.pitch) < EPS) pending.pitch = 0
  return out
}

/** 手势关闭 / 引擎卸载时清掉未消费的增量，避免下次开手势残留 */
export function resetRotation(): void {
  pending.yaw = 0
  pending.pitch = 0
}
