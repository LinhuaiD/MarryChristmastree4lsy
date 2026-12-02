import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { TREE_HEIGHT, TREE_RADIUS, type PhotoItem } from '../lib/config'
import { getFocusIndex } from '../lib/handFocus'

interface Props {
  photos: PhotoItem[]
}

/** 固定 7 张拍立得，编号 1-7；第 N 张上传照片显示在第 N 号相纸上，其余显示节日占位 */
const FRAME_COUNT = 7
/** 宝丽来相纸尺寸（经典接近正方、略竖），整体等比缩放 */
const PAPER_SCALE = 1.5
const PAPER_W = 0.72 * PAPER_SCALE
const PAPER_H = 0.8 * PAPER_SCALE
const PAPER_T = 0.028 * PAPER_SCALE
/** 绕树公转角速度，与 Decorations.tsx 的 group（dt * 0.12）一致 */
const SPIN = 0.12
/** 手持轻微晃动幅度（角度 rad / 平移 世界单位），克制不显眼 */
const HANDSHAKE_ROT = 0.014
const HANDSHAKE_POS = 0.014
/** OK 手势聚焦：相纸飞到镜头前的距离与放大倍率 */
const FOCUS_DISTANCE = 5.2
const FOCUS_SCALE = 2
/** 聚焦时其余相纸的暗度（乘到材质颜色上） */
const DIM_LEVEL = 0.3
/** 起始角度相位，避开正前方镜头 */
const START_ANGLE = 0.35

/** 7 个相纸高度错落表（沿用原相框位置） */
const HEIGHTS = [-2.4, 3.6, 0.3, 4.9, -0.9, 2.1, -3.6]
const RADII = HEIGHTS.map((y, i) => {
  const t = (y + TREE_HEIGHT / 2) / TREE_HEIGHT
  const treeR = TREE_RADIUS * (1 - t)
  return Math.max(treeR * 1.3, 4.2) + frac(Math.sin(i * 127.1 + 311.7) * 43758.5453) * 1.4
})

/** 内置节日占位图配色（相册空时用，再走宝丽来处理） */
const PALETTES: Array<[string, string]> = [
  ['#1a4a6a', '#081626'], ['#5a2432', '#180a10'], ['#25503c', '#0a1c13'],
  ['#3d2c60', '#120c20'], ['#6a4318', '#1f1408'], ['#1d4452', '#08131b'], ['#523040', '#180d13'],
]
const SYMBOLS = ['❄', '★', '✦', '❅', '✧', '❆', '✵']

function frac(x: number) { return x - Math.floor(x) }
function rnd(seed: number) { return frac(Math.sin(seed * 127.1 + 311.7) * 43758.5453) }

/** 相册为空时的圣诞主题占位画面（返回一个 canvas 作为源图） */
function makePlaceholder(i: number): HTMLCanvasElement {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const [inner, outer] = PALETTES[i % PALETTES.length]
  const g = ctx.createRadialGradient(size / 2, size * 0.38, 8, size / 2, size / 2, size * 0.78)
  g.addColorStop(0, inner)
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  for (let s = 0; s < 34; s++) {
    const x = rnd(i * 31 + s * 1.7) * size
    const y = rnd(i * 17 + s * 2.3) * size
    const r = 1 + rnd(i * 11 + s * 0.7) * 3
    ctx.fillStyle = `rgba(255,245,220,${0.25 + rnd(s + i) * 0.5})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(255,217,138,0.92)'
  ctx.font = '230px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(SYMBOLS[i % SYMBOLS.length], size / 2, size / 2 + 10)
  return canvas
}

/** cover 裁剪绘制：保持源图比例填满目标矩形 */
function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, x: number, y: number, w: number, h: number) {
  const sw = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width
  const sh = (src as HTMLImageElement).naturalHeight || (src as HTMLCanvasElement).height
  if (!sw || !sh) return
  const scale = Math.max(w / sw, h / sh)
  const dw = sw * scale
  const dh = sh * scale
  ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

/**
 * 把一张源照片完整转译为一张宝丽来即影即有相纸纹理：
 *  - 相纸外壳：暖白窄边（底部略宽一点点，克制不加宽留白）
 *  - 主体：源照片
 *  - 光学质感：轻微柔焦 + 柔和光晕 + 淡雾感显影 + 云状显影痕迹 + 细腻颗粒
 *  - 整体保持清晰、色彩饱满（饱和度/对比度略增，雾与柔焦都克制）
 */
function makePolaroidTexture(src: CanvasImageSource, seed: number): THREE.CanvasTexture {
  const W = 512
  const H = 568
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // 1) 相纸底色（暖白，略带纸质）
  ctx.fillStyle = '#f7f4ec'
  ctx.fillRect(0, 0, W, H)

  // 照片区域：四周窄白边，底部稍多一点点（宝丽来写字区语言，但不刻意加宽）
  const pad = 22
  const px = pad
  const py = pad
  const pw = W - pad * 2
  const ph = H - pad * 2 - 16

  ctx.save()
  ctx.beginPath()
  ctx.rect(px, py, pw, ph)
  ctx.clip()

  // 2) 主体照片：饱和度/对比度略增 → 色彩饱满不寡淡
  ctx.filter = 'saturate(1.14) contrast(1.05)'
  drawCover(ctx, src, px, py, pw, ph)
  ctx.filter = 'none'

  // 3) 轻微柔焦：叠一层很淡的模糊（主体仍清晰）
  ctx.save()
  ctx.filter = 'blur(3px)'
  ctx.globalAlpha = 0.2
  drawCover(ctx, src, px, py, pw, ph)
  ctx.restore()

  // 4) 柔和光晕：模糊亮部以 screen 叠加，低透明度避免发白
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  ctx.filter = 'blur(16px)'
  ctx.globalAlpha = 0.16
  drawCover(ctx, src, px, py, pw, ph)
  ctx.restore()

  // 5) 云状显影痕迹：几块低透明度暖/冷软斑，位置由 seed 决定
  for (let k = 0; k < 5; k++) {
    const cx = px + rnd(seed * 7 + k * 1.3) * pw
    const cy = py + rnd(seed * 11 + k * 2.1) * ph
    const rad = 70 + rnd(seed * 13 + k * 0.9) * 130
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
    const warm = k % 2 === 0
    g.addColorStop(0, warm ? 'rgba(255,238,205,0.10)' : 'rgba(188,214,242,0.08)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(px, py, pw, ph)
  }

  // 6) 淡淡雾感显影：整体极淡暖白，克制不冲淡照片
  ctx.fillStyle = 'rgba(255,250,238,0.05)'
  ctx.fillRect(px, py, pw, ph)

  // 7) 细腻颗粒：逐像素彩色噪点
  const idata = ctx.getImageData(px, py, pw, ph)
  const d = idata.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 15
    d[i] = Math.max(0, Math.min(255, d[i] + n))
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n))
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n))
  }
  ctx.putImageData(idata, px, py)
  ctx.restore()

  // 照片内边缘轻微压痕线（相纸质感）
  ctx.strokeStyle = 'rgba(90,78,58,0.16)'
  ctx.lineWidth = 2
  ctx.strokeRect(px - 1, py - 1, pw + 2, ph + 2)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export default function PolaroidFrames({ photos }: Props) {
  const groups = useRef<(THREE.Group | null)[]>([])
  /** 纹理按槽位索引存：0 号槽位 = 1 号相纸 = photos[0] */
  const [textures, setTextures] = useState<Record<number, THREE.Texture>>({})

  // 固定 7 个槽位（编号 1-7），布局不随照片数量变化
  const slots = useMemo(
    () => Array.from({ length: FRAME_COUNT }, (_, i) => ({
      index: i,
      angle: (i / FRAME_COUNT) * Math.PI * 2 + START_ANGLE,
      y: HEIGHTS[i],
      radius: RADII[i],
      floatPhase: i * 0.93 + 0.4,
      selfPhase: i * 0.7,
      shakePhase: i * 1.31 + 0.7,
    })),
    [],
  )

  // 已处理标记：effect 依赖绝不能放 textures（否则 setTextures 触发重跑、cleanup 把纹理 dispose 掉）
  const processed = useRef<Set<string>>(new Set())
  const ownedTextures = useRef<THREE.Texture[]>([])

  // 第 i 号相纸 = photos[i]；没有对应照片则显示节日占位。
  // key 同时含槽位与照片身份：照片增删/顺序变化时 slot-i 的内容变了就会重生成纹理。
  useEffect(() => {
    let cancelled = false
    Array.from({ length: FRAME_COUNT }, (_, i) => photos[i] || null).forEach((p, i) => {
      const key = `slot-${i}:${p ? p.id : 'placeholder'}`
      if (processed.current.has(key)) return
      processed.current.add(key)
      const apply = (src: CanvasImageSource) => {
        if (cancelled) return
        const tex = makePolaroidTexture(src, i + 1)
        ownedTextures.current.push(tex)
        setTextures((prev) => {
          const old = prev[i]
          if (old && old !== tex) old.dispose()
          return { ...prev, [i]: tex }
        })
      }
      if (p) {
        const img = new Image()
        img.onload = () => apply(img)
        img.onerror = () => apply(makePlaceholder(i))
        img.src = p.url
      } else {
        apply(makePlaceholder(i))
      }
    })
    return () => { cancelled = true }
  }, [photos])

  // 组件卸载才释放纹理
  useEffect(() => () => ownedTextures.current.forEach((t) => t.dispose()), [])

  const camera = useThree((s) => s.camera)
  const tmp = useMemo(
    () => ({
      dir: new THREE.Vector3(),
      focusPos: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      targetQuat: new THREE.Quaternion(),
      color: new THREE.Color(),
      euler: new THREE.Euler(),
    }),
    [],
  )
  /** 每张相纸的平滑位姿（平时环绕，聚焦时飞到镜头前） */
  const poses = useRef<Array<{ pos: THREE.Vector3; quat: THREE.Quaternion; scale: number; init: boolean }>>([])
  const faces = useRef<(THREE.Mesh | null)[]>([])

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const focused = getFocusIndex()
    // 收敛系数必须基于时间而非固定每帧（2026-12-01 修复「捏合→握拳没有过渡」）。
    // 旧代码 k=0.12/帧：headless 8fps 下要 2.6s 看着很平滑，但真机 60fps 下
    // 同样帧数只要 0.35s，肉眼就是瞬间跳回。改成指数收敛 1-exp(-rate*dt)，
    // 过渡时长与帧率无关。delta clamp 0.1 防切后台恢复的大跳。
    // 2026-12-01 用户要求：捏合聚焦展示加速（rate=10 → 到 95% 约 0.3s）。
    // 只让当前展示的那张加速；其余相纸变暗、以及握拳/手离开后的收回仍用 rate=4
    // （约 0.75s）保持与粒子回收同步。故 rate 在每张相纸循环内按 focused===i 选取。
    const dt = Math.min(delta, 0.1)
    camera.getWorldDirection(tmp.dir)
    // 镜头前 FOCUS_DISTANCE 处（避免贴到 near plane）
    tmp.focusPos.copy(camera.position).addScaledVector(tmp.dir, FOCUS_DISTANCE)

    slots.forEach((slot, i) => {
      const group = groups.current[i]
      if (!group) return
      let pose = poses.current[i]
      if (!pose) {
        pose = {
          pos: new THREE.Vector3(),
          quat: new THREE.Quaternion(),
          scale: 1,
          init: false,
        }
        poses.current[i] = pose
      }

      // 常态目标：绕树公转 + 高度分层 + 轻微漂浮 + 手持晃动，竖直径向朝外
      const a = slot.angle + t * SPIN
      tmp.targetPos.set(
        Math.cos(a) * slot.radius + Math.sin(t * 0.9 + slot.shakePhase) * HANDSHAKE_POS,
        slot.y + Math.sin(t * 0.55 + slot.floatPhase) * 0.28 + Math.sin(t * 1.3 + slot.shakePhase) * HANDSHAKE_POS,
        Math.sin(a) * slot.radius,
      )
      tmp.euler.set(0, Math.PI / 2 - a + Math.sin(t * 0.9 + slot.shakePhase) * HANDSHAKE_ROT * 0.4, 0)
      let targetScale = 1
      if (focused === i) {
        // 聚焦：飞到镜头前、正面朝镜头（OK 切照片时允许朝向镜头，与常态径向朝外不冲突）
        tmp.targetPos.copy(tmp.focusPos)
        tmp.targetQuat.copy(camera.quaternion)
        targetScale = FOCUS_SCALE
      } else {
        // 常态：竖直径向朝外。写入独立临时四元数，不能直接写 pose.quat（否则 slerp 原地打转）
        tmp.targetQuat.setFromEuler(tmp.euler)
      }

      // 当前展示的那张加速（rate=10）；其余（变暗/环绕/收回）保持 rate=4 与粒子同步
      const k = 1 - Math.exp(-(focused === i ? 10 : 4) * dt)
      if (!pose.init) {
        // 首帧直接就位，避免相纸从原点飞出来的开场动画
        pose.pos.copy(tmp.targetPos)
        pose.quat.copy(tmp.targetQuat)
        pose.scale = targetScale
        pose.init = true
      } else {
        pose.pos.lerp(tmp.targetPos, k)
        pose.quat.slerp(tmp.targetQuat, k)
        pose.scale += (targetScale - pose.scale) * k
      }
      group.position.copy(pose.pos)
      group.quaternion.copy(pose.quat)
      group.scale.setScalar(pose.scale)

      // 聚焦时其余相纸变暗，突出当前这张
      const face = faces.current[i]
      if (face) {
        const mat = face.material as THREE.MeshBasicMaterial
        const level = focused >= 0 && focused !== i ? DIM_LEVEL : 1
        tmp.color.setRGB(level, level, level)
        mat.color.lerp(tmp.color, 1 - Math.exp(-4 * dt))
      }
    })
  })

  return (
    <group name="polaroid-frames">
      {slots.map((slot, i) => {
        const tex = textures[i]
        return (
          <group
            key={i}
            name={`polaroid-${i}`}
            userData={{ type: 'polaroid', index: i }}
            ref={(el) => { groups.current[i] = el }}
          >
            {/* 相纸厚度背板（白色硬挺相纸） */}
            <mesh name={`paper-back-${i}`} position={[0, 0, -PAPER_T / 2]}>
              <boxGeometry args={[PAPER_W, PAPER_H, PAPER_T]} />
              <meshStandardMaterial color="#f4f1e8" roughness={0.9} metalness={0} />
            </mesh>
            {/* 宝丽来相纸正面（纹理已含白边+照片+光学质感）
                key 用 tex.uuid：纹理生成后强制重建 material，避免 transparent 属性切换不触发 shader 重编译 */}
            <mesh
              name={`polaroid-face-${i}`}
              position={[0, 0, 0.002]}
              ref={(el) => { faces.current[i] = el }}
            >
              <planeGeometry args={[PAPER_W, PAPER_H]} />
              <meshBasicMaterial key={tex ? tex.uuid : 'pending'} map={tex} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}
