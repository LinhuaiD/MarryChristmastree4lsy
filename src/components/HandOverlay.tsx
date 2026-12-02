import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { IDLE_HAND, LITE, type GestureName, type HandData } from '../lib/config'
import { classify, createHands, ensureHandsRuntime } from '../lib/gesture'
import { diffTips, pushRotation, readTips, resetRotation, toRotation, type TipPoint } from '../lib/handDrag'
import { advanceFocus, isShowing, resetFocus, resetFromFist, setBurst } from '../lib/handFocus'

interface Props {
  active: boolean
  onHandData: (data: HandData) => void
  /** 引擎就绪状态上报：ready 时才点亮状态栏的绿色指示灯 */
  onReadyChange: (ready: boolean) => void
  onClose: () => void
}

type Status = 'loading' | 'ready' | 'error'

/**
 * MediaPipe Hands 的 send() 会在主线程同步跑 WASM 推理（完整模型 + tflite），
 * 和 r3f 的 rAF 渲染循环抢同一个线程。无头实测：视频推帧后会出现秒级长任务，
 * 帧率 10.6 → 4.3 fps；而单纯高频 setState 只让 10.1 → 10.0 fps。
 * 所以卡顿主因是推理本身，不是 React 重渲染。
 *
 * 这里的优化（不改手势阈值、不改任何视觉参数）：
 *  1. 推理循环改成「可变间隔」的 setTimeout，按设备给频率上限；
 *  2. 用 rAF 帧间隔相对基线做自适应降频，持续掉帧就逐级拉长推理间隔；
 *     （模型默认已是 lite，不需要运行时再切）；
 *  3. onResults 对手势数据去重 —— 手势状态变了立即上报，
 *     坐标只在移动超过阈值或超过 250ms 才上报，避免每帧触发整棵 React 树 reconcile。
 */
const BASE_INTERVAL = LITE ? 100 : 66
const MAX_INTERVAL = LITE ? 220 : 160
const INTERVAL_STEP = 33
/** 坐标变化小于这个归一化阈值就认为手没动（约 2% 画面宽） */
const MOVE_EPS = 0.02
/** 无论如何每 400ms 至少上报一次，防止长时间静默 */
const EMIT_MAX_GAP = 400

/** 右下角摄像头预览窗默认隐藏（用户 2026-11-27 要求）。
 *  手势状态只靠状态栏那颗绿色指示灯表达；窗口仍完整挂载、video 照常解码出帧，
 *  只是不可见、不可交互。需要恢复预览时把这个常量改成 true 即可。 */
const HAND_WINDOW_DEFAULT_VISIBLE = true // 用户要求保留手势预览窗可见（仅窗口，无诊断数据）

export default function HandOverlay({ active, onHandData, onReadyChange, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [errorText, setErrorText] = useState('')
  const handCb = useRef(onHandData)
  handCb.current = onHandData
  const readyCb = useRef(onReadyChange)
  readyCb.current = onReadyChange

  useEffect(() => {
    if (!active) return
    let cancelled = false
    let hands: any = null
    let loopTimer = 0
    let rafId = 0
    let stream: MediaStream | null = null
    let pinching = false
    let lastFrame = -1
    let sending = false
    let drawTick = 0
    /** 上一帧五个指尖镜像后的坐标；只在张掌(OPEN)期间连续跟踪 */
    let prevTips: TipPoint[] | null = null

    // —— 推理节流状态 ——
    let interval = BASE_INTERVAL
    let baseline = 0
    const baselineGaps: number[] = []
    /** 最近 24 帧的帧间隔，用「慢帧占比」判定，对间歇性卡顿也敏感 */
    const recentGaps: number[] = []
    let cooldownUntil = 0
    let lastRaf = 0

    // —— 上报去重状态 ——
    let lastGesture: GestureName = 'IDLE'
    let lastX = 0
    let lastY = 0
    let lastPresent = false
    let lastEmitAt = 0

    /** 模型默认已是 lite，卡顿时只逐级拉长推理间隔（只降不升，靠冷却控制节奏） */
    const downgrade = () => {
      if (interval < MAX_INTERVAL) interval = Math.min(MAX_INTERVAL, interval + INTERVAL_STEP)
    }

    /** 用 rAF 帧间隔相对基线判断「是否真的卡了」，避免把低帧率设备误判成卡顿 */
    const monitor = (ts: number) => {
      if (cancelled) return
      if (lastRaf) {
        const gap = ts - lastRaf
        if (document.visibilityState === 'visible') {
          if (baseline === 0) {
            // 预热：收集正常帧间隔的中位数作为基线，滤掉初始化/切后台的异常大跳变
            if (gap < 500) baselineGaps.push(gap)
            if (baselineGaps.length >= 20) {
              const sorted = [...baselineGaps].sort((a, b) => a - b)
              baseline = Math.max(8, sorted[Math.floor(sorted.length / 2)])
            }
          } else {
            // 滑动窗口：最近 24 帧里慢帧 >= 8 就降一级；靠冷却控制降级节奏，窗口不清空
            recentGaps.push(gap)
            if (recentGaps.length > 24) recentGaps.shift()
            if (ts > cooldownUntil && recentGaps.length >= 16) {
              const slow = recentGaps.filter((g) => g > baseline * 1.4).length
              if (slow >= 8) {
                cooldownUntil = ts + 1500
                downgrade()
              }
            }
          }
        }
      }
      lastRaf = ts
      rafId = requestAnimationFrame(monitor)
    }

    /** 手势状态变化立即上报；坐标微动不上报，避免每帧 App 全树重渲染 */
    const emit = (data: HandData) => {
      const now = performance.now()
      const changed = data.gesture !== lastGesture || data.isPresent !== lastPresent
      const moved = Math.abs(data.x - lastX) > MOVE_EPS || Math.abs(data.y - lastY) > MOVE_EPS
      if (!changed && !moved && now - lastEmitAt < EMIT_MAX_GAP) return
      lastGesture = data.gesture
      lastX = data.x
      lastY = data.y
      lastPresent = data.isPresent
      lastEmitAt = now
      handCb.current(data)
    }

    setStatus('loading')
    setErrorText('')
    readyCb.current(false)

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play().catch(() => undefined)

        await ensureHandsRuntime()
        if (cancelled) return

        hands = createHands()
        hands.onResults((results: any) => {
          if (cancelled) return
          const canvas = canvasRef.current
          const v = videoRef.current
          if (!canvas || !v) return
          const w = v.videoWidth || 640
          const h = v.videoHeight || 480
          const lm = results?.multiHandLandmarks?.[0]

          // 骨架绘制隔帧做（约 7~8Hz 足够跟手），分类和上报仍每帧做，手势响应不延迟
          drawTick += 1
          if (drawTick % 2 === 0) {
            if (canvas.width !== w) canvas.width = w
            if (canvas.height !== h) canvas.height = h
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.clearRect(0, 0, w, h)
              if (lm && window.drawConnectors && window.drawLandmarks) {
                window.drawConnectors(ctx, lm, window.HAND_CONNECTIONS, { color: '#7ce0b0', lineWidth: 2 })
                window.drawLandmarks(ctx, lm, { color: '#ff8a94', lineWidth: 1, radius: 1.6 })
              }
            }
          }

          if (lm) {
            const r = classify(lm, pinching)
            // 展示态下握拳 → 从照片放大展示平滑过渡回默认态（粒子回收、相纸恢复环绕）。
            // gesture.ts 里握拳(openScore<FIST_SCORE)会强制退出 pinching，所以本帧
            // r.pinching=false、下面的 advanceFocus 上升沿不会误触发；resetFromFist
            // 与局部 pinching 变量无关，放这里只是先处理退出态、再处理进入态。
            // 默认态/仅爆开未展示时握拳不做任何事（resetFromFist 内部有 isShowing 守卫）。
            if (r.gesture === 'FIST') resetFromFist()
            // 张掌 → 锁存粒子爆开态（只爆开，不触发展示；展示要等爆开后再捏合）
            if (r.gesture === 'OPEN') setBurst()
            // 爆开态下 OK 捏合上升沿 → 依次展示下一张相纸（非爆开态 advanceFocus 内部忽略）。
            // 不能只看 r.gesture === 'PINCH'，因为捏合有滞回，那会在多帧里重复触发。
            if (r.pinching && !pinching) advanceFocus()
            pinching = r.pinching
            emit({ x: r.x, y: r.y, gesture: r.gesture, isPresent: true })

            // 张掌爆开期间：五个指尖整体平移 → 转视角（等同鼠标按住拖动）。
            // 只走 handDrag 单例通道，不进 React state，也不参与粒子爆开位置计算。
            // 进入拍立得展示态后禁用拖拽：展示时粒子/视角跟随树默认旋转，不跟手移动。
            if (r.gesture === 'OPEN' && !isShowing()) {
              const tips = readTips(lm)
              if (prevTips) {
                const rot = toRotation(diffTips(tips, prevTips))
                if (rot) pushRotation(rot)
              }
              prevTips = tips
            } else {
              // 非张掌 / 展示态：清掉基准，避免握拳/悬停后再张掌时把中间位移算成一次大幅跳变
              prevTips = null
            }
          } else {
            // 手离开画面 → 解锁爆开态、收回拍立得，回到默认（粒子正常、相纸环绕）
            resetFocus()
            pinching = false
            prevTips = null
            emit(IDLE_HAND)
          }
        })

        // 推理循环：每次调度都读取最新的 interval，所以自适应降频能立即生效。
        // sending 标志保证同一时刻只有一帧推理在跑，慢设备上自动跳过后续帧。
        const loop = async () => {
          if (cancelled) return
          const v = videoRef.current
          if (v && hands && !v.paused && v.readyState >= 2 && !sending && v.currentTime !== lastFrame) {
            lastFrame = v.currentTime
            sending = true
            try {
              await hands.send({ image: v })
            } catch {
              /* 单帧失败忽略，下一帧继续 */
            } finally {
              sending = false
            }
          }
          loopTimer = window.setTimeout(loop, interval)
        }
        loop()
        rafId = requestAnimationFrame(monitor)

        setStatus('ready')
        readyCb.current(true)
      } catch (err: any) {
        if (cancelled) return
        setStatus('error')
        setErrorText(err?.name === 'NotAllowedError' ? '摄像头未授权' : '摄像头不可用')
        readyCb.current(false)
      }
    }

    start()

    return () => {
      cancelled = true
      if (loopTimer) window.clearTimeout(loopTimer)
      if (rafId) cancelAnimationFrame(rafId)
      try {
        hands?.close?.()
      } catch {
        /* ignore */
      }
      stream?.getTracks().forEach((t) => t.stop())
      handCb.current(IDLE_HAND)
      readyCb.current(false)
      prevTips = null
      resetRotation()
      resetFocus()
    }
  }, [active])

  if (!active) return null

  return (
    <div className={HAND_WINDOW_DEFAULT_VISIBLE ? 'hand-window' : 'hand-window hidden'} aria-hidden={!HAND_WINDOW_DEFAULT_VISIBLE}>
      <div className="hand-frame">
        <video ref={videoRef} className="hand-video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="hand-skeleton" />
        {status !== 'ready' && (
          <div className="hand-placeholder">
            {status === 'loading' ? '手势引擎加载中…' : errorText || '摄像头不可用'}
          </div>
        )}
      </div>
      <div className="hand-footer">
        <span className={status === 'ready' ? 'hand-state ready' : 'hand-state'}>
          {status === 'ready' ? '手势识别中' : status === 'loading' ? '加载中' : '未连接'}
        </span>
        <button type="button" className="hand-close" onClick={onClose} title="收起画面">
          <X size={13} />
        </button>
      </div>
    </div>
  )
}
