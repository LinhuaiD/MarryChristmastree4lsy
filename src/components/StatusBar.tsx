import { Camera, CameraOff, Pause, Play, Settings2 } from 'lucide-react'

interface Props {
  /** 手势引擎是否已准备完毕：只有为 true 时才亮起左侧绿色指示灯 */
  handReady: boolean
  cameraOn: boolean
  playing: boolean
  panelOpen: boolean
  onToggleCamera: () => void
  onToggleMusic: () => void
  onTogglePanel: () => void
}

export default function StatusBar({
  handReady,
  cameraOn,
  playing,
  panelOpen,
  onToggleCamera,
  onToggleMusic,
  onTogglePanel,
}: Props) {
  return (
    <>
      <div className="status-pill">
        {/* 手势提示只保留这一颗灯：引擎 ready 才亮起，其余状态不显示任何手势文案 */}
        {handReady && <span className="status-dot" aria-hidden="true" />}
        <span className="status-mode">圣诞树</span>
      </div>

      <div className="top-actions">
        <button
          type="button"
          className={playing ? 'icon-btn on' : 'icon-btn'}
          onClick={onToggleMusic}
          title="圣诞音乐"
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
          <span>{playing ? '暂停音乐' : '播放音乐'}</span>
        </button>

        <button
          type="button"
          className={cameraOn ? 'icon-btn on' : 'icon-btn'}
          onClick={onToggleCamera}
          title="手势控制（需要摄像头）"
        >
          {cameraOn ? <Camera size={15} /> : <CameraOff size={15} />}
          <span>手势</span>
        </button>

        <button
          type="button"
          className={panelOpen ? 'icon-btn on square' : 'icon-btn square'}
          onClick={onTogglePanel}
          title="圣诞布置"
        >
          <Settings2 size={16} />
        </button>
      </div>
    </>
  )
}
