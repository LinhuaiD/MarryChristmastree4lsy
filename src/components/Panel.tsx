import { useRef } from 'react'
import { ImagePlus, Pause, Play, Upload, X } from 'lucide-react'
import type { DecorConfig, PhotoItem } from '../lib/config'

interface Props {
  open: boolean
  config: DecorConfig
  photos: PhotoItem[]
  playing: boolean
  trackName: string
  onClose: () => void
  onConfigChange: <K extends keyof DecorConfig>(key: K, value: DecorConfig[K]) => void
  onAddPhotos: (files: FileList | null) => void
  onRemovePhoto: (id: string) => void
  onToggleMusic: () => void
  onUploadMusic: (file: File | null) => void
}

export default function Panel({
  open,
  config,
  photos,
  playing,
  trackName,
  onClose,
  onConfigChange,
  onAddPhotos,
  onRemovePhoto,
  onToggleMusic,
  onUploadMusic,
}: Props) {
  const photoInput = useRef<HTMLInputElement>(null)
  const audioInput = useRef<HTMLInputElement>(null)

  return (
    <aside className={`panel ${open ? 'open' : ''}`}>
      <div className="panel-head">
        <span className="panel-title">圣诞布置</span>
        <button type="button" className="panel-close" onClick={onClose} title="关闭">
          <X size={14} />
        </button>
      </div>

      <div className="panel-body">
        <section className="panel-section">
          <div className="panel-label">星光粒子</div>
          <div className="range-head">
            <span>数量</span>
            <span className="range-value">{config.particleCount}</span>
          </div>
          <input
            type="range"
            min={1000}
            max={10000}
            step={500}
            value={config.particleCount}
            onChange={(e) => onConfigChange('particleCount', Number(e.target.value))}
          />
          <div className="color-row">
            <label>
              <span>粒子颜色</span>
              <input
                type="color"
                value={config.particleColor1}
                onChange={(e) => onConfigChange('particleColor1', e.target.value)}
              />
            </label>
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-label">礼物盒与彩球</div>
          <div className="range-head">
            <span>礼物盒</span>
            <span className="range-value">{config.boxCount}</span>
          </div>
          <input
            type="range"
            min={0}
            max={600}
            step={10}
            value={config.boxCount}
            onChange={(e) => onConfigChange('boxCount', Number(e.target.value))}
          />
          <div className="range-head">
            <span>彩球</span>
            <span className="range-value">{config.bellCount}</span>
          </div>
          <input
            type="range"
            min={0}
            max={600}
            step={10}
            value={config.bellCount}
            onChange={(e) => onConfigChange('bellCount', Number(e.target.value))}
          />
          <div className="color-row three">
            <label>
              <span>礼盒 A</span>
              <input
                type="color"
                value={config.boxColor1}
                onChange={(e) => onConfigChange('boxColor1', e.target.value)}
              />
            </label>
            <label>
              <span>礼盒 B</span>
              <input
                type="color"
                value={config.boxColor2}
                onChange={(e) => onConfigChange('boxColor2', e.target.value)}
              />
            </label>
            <label>
              <span>彩球</span>
              <input
                type="color"
                value={config.bellColor}
                onChange={(e) => onConfigChange('bellColor', e.target.value)}
              />
            </label>
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-label">回忆相册</div>
          <button type="button" className="ghost-btn" onClick={() => photoInput.current?.click()}>
            <ImagePlus size={13} />
            添加照片
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => {
              onAddPhotos(e.target.files)
              e.target.value = ''
            }}
          />
          <div className="gallery">
            {photos.length === 0 && <div className="gallery-empty">还没有照片</div>}
            {photos.map((p) => (
              <div className="thumb" key={p.id}>
                <img src={p.url} alt={p.name || ''} />
                <button
                  type="button"
                  className="thumb-del"
                  onClick={() => onRemovePhoto(p.id)}
                  title="删除"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
          <p className="hint">支持 JPG / PNG / WEBP，照片只保存在本机浏览器</p>
        </section>

        <section className="panel-section">
          <div className="panel-label">圣诞音乐</div>
          <div className="music-row">
            <button type="button" className={playing ? 'round-btn on' : 'round-btn'} onClick={onToggleMusic}>
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <div className="track-name">{trackName}</div>
          </div>
          <button type="button" className="ghost-btn" onClick={() => audioInput.current?.click()}>
            <Upload size={13} />
            上传本地音乐
          </button>
          <input
            ref={audioInput}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              onUploadMusic(e.target.files?.[0] || null)
              e.target.value = ''
            }}
          />
        </section>
      </div>
    </aside>
  )
}
