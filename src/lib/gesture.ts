import { assetUrl, type GestureName } from './config'

export interface Landmark {
  x: number
  y: number
  z: number
}

export interface Classified {
  x: number
  y: number
  gesture: GestureName
  pinching: boolean
  /** 指尖到手腕的平均 3D 距离，越大手掌张得越开（旋转不变量） */
  openScore: number
  pinchingDistance: number
}

declare global {
  interface Window {
    Hands: any
    drawConnectors: any
    drawLandmarks: any
    HAND_CONNECTIONS: any
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve()
    const el = document.createElement('script')
    el.src = src
    el.async = true
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`Failed to load ${src}`))
    document.body.appendChild(el)
  })
}

export async function ensureHandsRuntime() {
  await loadScript(assetUrl('mediapipe/drawing_utils/drawing_utils.js'))
  await loadScript(assetUrl('mediapipe/hands/hands.js'))
  if (!window.Hands) throw new Error('MediaPipe Hands global missing')
}

export function createHands() {
  const hands = new window.Hands({
    locateFile: (file: string) => assetUrl(`mediapipe/hands/${file}`),
  })
  hands.setOptions({
    maxNumHands: 1,
    // 默认用 lite 模型：推理耗时约为 full 的 1/2~1/3，是手势卡顿的主要瓶颈。
    // hands.js 会据此加载 hand_landmark_lite.tflite（public/mediapipe/hands/ 已备齐）。
    // 21 个 landmark 的精度对张掌/捏合/握拳这类粗粒度判定完全够用。
    modelComplexity: 0,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
  return hands
}

const FINGERTIPS = [4, 8, 12, 16, 20]
// 拇指 IP + 食指/中指/无名指/小指 PIP，用于「指尖是否伸直」判据
const FINGER_MIDS = [3, 6, 10, 14, 18]
const PINCH_ENTER = 0.12
const PINCH_EXIT = 0.18
const OPEN_SCORE = 0.28
const FIST_SCORE = 0.16
const EXT_RATIO = 1.12
const EXT_OPEN = 4

/** 3D 距离：旋转不变量。手掌从竖直翻平时 2D 投影会塌缩，3D 不会。 */
function d3(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

/**
 * 手势判定：
 * - 张开度 / 捏合距离都用 3D（含 z），避免手掌往下翻平时 2D 投影塌缩被误判 FIST/PINCH；
 * - 再加「指尖伸直数 ext」：指尖到手腕的 3D 距离 > 对应指节到手腕 * 1.12 记一根。
 *   张掌 ext=5、握拳 ext≈0，与手掌朝向无关，作为张开的充分条件（与 3D 距离双保险）；
 * - 半张手落在中间带则保持 HOVER；PINCH 仍带滞回防手抖，且两指都伸直时不进捏合。
 */
export function classify(lm: Landmark[], wasPinching: boolean): Classified {
  const wrist = lm[0]
  let sum = 0
  let extended = 0
  let nonThumbExtended = 0
  for (let i = 0; i < FINGERTIPS.length; i++) {
    const tipDist = d3(lm[FINGERTIPS[i]], wrist)
    sum += tipDist
    if (tipDist > d3(lm[FINGER_MIDS[i]], wrist) * EXT_RATIO) {
      extended++
      if (i > 0) nonThumbExtended++   // 食指~小指，排除拇指
    }
  }
  const openScore = sum / FINGERTIPS.length
  const pinchDist = d3(lm[4], lm[8])

  // 拇指与食指都伸直时不可能是捏合（哪怕两指尖投影很近），挡住翻平时的偶发误触发
  const thumbExtended = d3(lm[4], wrist) > d3(lm[3], wrist) * EXT_RATIO
  const indexExtended = d3(lm[8], wrist) > d3(lm[6], wrist) * EXT_RATIO
  const pinchCandidate = pinchDist < PINCH_ENTER && !(thumbExtended && indexExtended)

  // 整手蜷缩（握拳）时即使拇指食指贴在一起也不是捏合。
  // 2026-12-01 用户要求「展示态下捏合转握拳 → 回默认态」。
  // 【真机数据修正】最初只用 openScore<FIST_SCORE(0.16)，但真机 OK→面向摄像头握拳时
  // 实测 openScore=0.191（拇指横搭外侧 tips=0.26 拉高均值 + 朝向放大深度）→ 判不出 FIST。
  // 决定性线索：同一帧 ext=1（只有拇指伸直，四指全蜷）——ext 基于 tipDist>midDist*1.12
  // 的相对比值，是旋转/朝向不变量，比绝对距离可靠。改判据：ext<=1 或 openScore<0.16。
  // 安全性：真捏合(OK)其余三指伸直→nonThumbExtended≈3，张掌≈4，都不会误判；
  // 握拳四指全蜷→nonThumbExtended=0。用非拇指伸直数比总 ext 更稳（拇指横搭可能伸直）。
  const isFist = nonThumbExtended <= 1 || openScore < FIST_SCORE
  let pinching = wasPinching
  if (isFist) {
    pinching = false
  } else if (pinching) {
    if (pinchDist > PINCH_EXIT) pinching = false
  } else if (pinchCandidate) {
    pinching = true
  }

  let gesture: GestureName = 'HOVER'
  if (pinching) gesture = 'PINCH'
  // ext 与 3D 张开度双保险：任一满足就判张开，避免 landmark 抖动瞬间让张掌掉出 OPEN
  else if (extended >= EXT_OPEN || openScore > OPEN_SCORE) gesture = 'OPEN'
  else if (isFist) gesture = 'FIST'

  // 镜像 x，跟镜面摄像头一致
  return {
    x: 1 - lm[8].x,
    y: lm[8].y,
    gesture,
    pinching,
    openScore,
    pinchingDistance: pinchDist,
  }
}
