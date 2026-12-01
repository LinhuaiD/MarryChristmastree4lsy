import { useEffect, useRef, useState } from 'react'
import { Images, Plus, X } from 'lucide-react'
import type { PhotoItem } from '../lib/config'

interface Props {
  photos: PhotoItem[]
  onAddPhotos: (files: FileList | null) => void
  onRemovePhoto: (id: string) => void
}

/**
 * 左上角「回忆相册」入口。
 * 胶囊按钮点开后是一块下拉面板：照片网格 + 上传格子。
 * 照片走的是和设置面板同一套 IndexedDB 存储，两边数据一致。
 */
export default function GalleryButton({ photos, onAddPhotos, onRemovePhoto }: Props) {
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  // 点外面自动收起
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="gallery-entry" ref={wrapRef}>
      <button
        type="button"
        className={open ? 'gallery-trigger on' : 'gallery-trigger'}
        onClick={() => setOpen((v) => !v)}
        title="回忆相册"
      >
        <Images size={14} />
        <span>回忆相册</span>
      </button>

      {open && (
        <div className="gallery-pop">
          <div className="gallery-pop-head">
            <span className="gallery-pop-title">回忆相册</span>
            <span className="gallery-pop-count">{photos.length} 张</span>
          </div>

          <div className="gallery-pop-grid">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => {
                onAddPhotos(e.target.files)
                e.target.value = ''
              }}
            />
            <button type="button" className="gallery-add" onClick={() => input.current?.click()} title="添加照片">
              <Plus size={16} />
            </button>
            {photos.map((p) => (
              <div className="gallery-cell" key={p.id}>
                <img src={p.url} alt={p.name || ''} />
                <button
                  type="button"
                  className="gallery-cell-del"
                  onClick={() => onRemovePhoto(p.id)}
                  title="删除"
                >
                  <X size={10} />
                </button>
              </div>
            ))}
          </div>

          {photos.length === 0 && <div className="gallery-pop-empty">还没有照片，点 + 上传</div>}
        </div>
      )}
    </div>
  )
}
