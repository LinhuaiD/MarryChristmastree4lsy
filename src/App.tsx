import { useCallback, useEffect, useRef, useState } from 'react'
import Scene from './components/Scene'
import Panel from './components/Panel'
import StatusBar from './components/StatusBar'
import HandOverlay from './components/HandOverlay'
import GalleryButton from './components/GalleryButton'
import { audioEngine } from './lib/audio'
import {
  DEFAULT_CONFIG,
  IDLE_HAND,
  type DecorConfig,
  type HandData,
  type Mode,
  type PhotoItem,
} from './lib/config'
import {
  ACCEPTED_IMAGE,
  defaultTrackName,
  defaultTrackUrl,
  listPhotoBlobs,
  removePhoto,
  resizePhoto,
  savePhoto,
} from './lib/photoStore'

/** 展示模式固定为圣诞树 —— 2026-11-27 用户取消「星光漂浮模式」。
 *  保留 Mode 类型与底层 FLOAT 分支是为了不改动粒子树 / 彩灯 / 礼盒等已验证的渲染逻辑，
 *  只是不再有任何入口能把 mode 切成 'FLOAT'。 */
const MODE: Mode = 'TREE'

export default function App() {
  const [config, setConfig] = useState<DecorConfig>(DEFAULT_CONFIG)
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [hand, setHand] = useState<HandData>(IDLE_HAND)
  const [pressing, setPressing] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  /** 手势识别默认开启（2026-11-30 用户要求）：App 在密码门解锁后才挂载，
   *  所以进入即自动申请摄像头、启动手势引擎，无需再点「手势」按钮。 */
  const [cameraOn, setCameraOn] = useState(true)
  /** 手势引擎就绪状态：只在 ready 时点亮状态栏左侧的绿色指示灯 */
  const [handReady, setHandReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [trackUrl, setTrackUrl] = useState<string>(() => defaultTrackUrl())
  const [trackName, setTrackName] = useState<string>(defaultTrackName)
  const pointer = useRef({ x: 10, y: 10 })

  // 相册：从 IndexedDB 恢复
  useEffect(() => {
    let cancelled = false
    const created: string[] = []
    listPhotoBlobs()
      .then((rows) => {
        if (cancelled) return
        const items = rows.map((row) => {
          const url = URL.createObjectURL(row.blob)
          created.push(url)
          return { id: row.id, url, name: row.name }
        })
        setPhotos(items)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      created.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  // 进入后自动播放背景音乐（2026-11-30 用户要求）。
  // App 是在密码门「进入」点击的同一轮更新里挂载的，仍在用户手势激活窗口内，
  // 所以挂载即 play 能被浏览器允许。若被拦截（个别浏览器手势窗口更短），
  // 再退回到「首次点击」兜底。
  useEffect(() => {
    let cancelled = false
    const tryPlay = async () => {
      const ok = await audioEngine.play(trackUrl)
      if (!cancelled && ok) setPlaying(true)
      return ok
    }
    const unlock = () => {
      tryPlay()
    }
    // 先尝试直接播放；失败则监听首次交互兜底
    tryPlay().then((ok) => {
      if (!ok && !cancelled) {
        window.addEventListener('pointerdown', unlock, { once: true })
        window.addEventListener('touchstart', unlock, { once: true })
      }
    })
    return () => {
      cancelled = true
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('touchstart', unlock)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 鼠标坐标给照片墙做悬停
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1
      pointer.current.y = -(e.clientY / window.innerHeight) * 2 + 1
    }
    const onLeave = () => {
      pointer.current.x = 10
      pointer.current.y = 10
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  const handleConfigChange = useCallback(
    <K extends keyof DecorConfig>(key: K, value: DecorConfig[K]) => {
      setConfig((prev) => ({ ...prev, [key]: value }))
    },
    [],
  )

  const handlePressChange = useCallback((value: boolean) => setPressing(value), [])
  const handleHoverPhoto = useCallback(() => undefined, [])

  const toggleMusic = useCallback(async () => {
    if (audioEngine.playing) {
      audioEngine.pause()
      setPlaying(false)
      return
    }
    const ok = await audioEngine.play(trackUrl)
    setPlaying(ok)
  }, [trackUrl])

  const uploadMusic = useCallback(async (file: File | null) => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setTrackUrl(url)
    setTrackName(file.name.replace(/\.[^.]+$/, '') || '未知曲目')
    const ok = await audioEngine.play(url)
    setPlaying(ok)
  }, [])

  const addPhotos = useCallback(async (files: FileList | null) => {
    if (!files || !files.length) return
    const accepted = Array.from(files).filter((f) => ACCEPTED_IMAGE.includes(f.type))
    const added: PhotoItem[] = []
    for (const file of accepted) {
      const blob = await resizePhoto(file)
      if (!blob) continue
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await savePhoto({ id, name: file.name, blob }).catch(() => undefined)
      added.push({ id, url: URL.createObjectURL(blob), name: file.name })
    }
    if (added.length) setPhotos((prev) => [...prev, ...added])
  }, [])

  const dropPhoto = useCallback(async (id: string) => {
    await removePhoto(id).catch(() => undefined)
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return prev.filter((p) => p.id !== id)
    })
  }, [])

  return (
    <div className="app">
      <Scene
        mode={MODE}
        config={config}
        hand={hand}
        photos={photos}
        pointer={pointer.current}
        pressing={pressing}
        onPressChange={handlePressChange}
        onHoverPhoto={handleHoverPhoto}
      />

      <div className="ui-layer">
        <StatusBar
          handReady={handReady}
          cameraOn={cameraOn}
          playing={playing}
          panelOpen={panelOpen}
          onToggleCamera={() => setCameraOn((v) => !v)}
          onToggleMusic={toggleMusic}
          onTogglePanel={() => setPanelOpen((v) => !v)}
        />

        <GalleryButton photos={photos} onAddPhotos={addPhotos} onRemovePhoto={dropPhoto} />

        <Panel
          open={panelOpen}
          config={config}
          photos={photos}
          playing={playing}
          trackName={trackName}
          onClose={() => setPanelOpen(false)}
          onConfigChange={handleConfigChange}
          onAddPhotos={addPhotos}
          onRemovePhoto={dropPhoto}
          onToggleMusic={toggleMusic}
          onUploadMusic={uploadMusic}
        />

        <HandOverlay
          active={cameraOn}
          onHandData={setHand}
          onReadyChange={setHandReady}
          onClose={() => setCameraOn(false)}
        />
      </div>
    </div>
  )
}
