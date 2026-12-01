/**
 * 音乐与频谱：一个 <audio> 元素贯穿全站，MediaElementSource -> Analyser -> 扬声器。
 * 频谱平均值用来驱动粒子亮度、礼物盒脉动和整组旋转。
 */
class AudioEngine {
  private el: HTMLAudioElement | null = null
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private source: MediaElementAudioSourceNode | null = null
  private freq = new Uint8Array(0)
  private level = 0
  private currentSrc = ''

  private ensure() {
    if (!this.el) {
      const el = new Audio()
      el.loop = true
      el.preload = 'auto'
      el.volume = 0.6
      this.el = el
    }
    if (!this.ctx) {
      const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext
      this.ctx = new Ctor()
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 256
      this.analyser.smoothingTimeConstant = 0.78
      this.freq = new Uint8Array(this.analyser.frequencyBinCount)
      this.source = this.ctx.createMediaElementSource(this.el)
      this.source.connect(this.analyser)
      this.analyser.connect(this.ctx.destination)
    }
  }

  get element() {
    this.ensure()
    return this.el!
  }

  get playing() {
    return !!this.el && !this.el.paused && !this.el.ended
  }

  get src() {
    return this.currentSrc
  }

  setSource(src: string) {
    this.ensure()
    if (this.currentSrc === src) return
    this.currentSrc = src
    this.el!.src = src
  }

  /**
   * 在用户手势的同步阶段调用：提前创建 AudioContext 并 resume，
   * 建立浏览器的音频播放许可。密码门异步校验密码会消耗 transient activation，
   * 所以必须在「进入」点击的第一行（任何 await 之前）同步调用本方法，
   * 之后 App 挂载再 play() 才不会被自动播放策略拦截。
   */
  unlockGesture() {
    this.ensure()
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume()
  }

  /** 必须在用户手势里调用，否则浏览器会拦截自动播放 */
  async play(src?: string) {
    this.ensure()
    if (src) this.setSource(src)
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume()
    try {
      await this.el!.play()
      return true
    } catch {
      return false
    }
  }

  pause() {
    this.el?.pause()
  }

  setVolume(v: number) {
    this.ensure()
    this.el!.volume = Math.max(0, Math.min(1, v))
  }

  /** 0..1 的平滑能量值，未播放时缓慢归零 */
  getLevel(): number {
    if (!this.analyser || !this.playing) {
      this.level += (0 - this.level) * 0.04
      return this.level
    }
    this.analyser.getByteFrequencyData(this.freq)
    let sum = 0
    const n = Math.min(this.freq.length, 96)
    for (let i = 0; i < n; i++) sum += this.freq[i]
    const raw = sum / n / 255
    this.level += (raw - this.level) * 0.18
    return this.level
  }
}

export const audioEngine = new AudioEngine()
