export const PALETTE = {
  primary: '#ffd98a',
  secondary: '#ff5964',
  accent: '#fff7e6',
  ice: '#9fd8ff',
  bg: '#070b18',
} as const

export const TREE_HEIGHT = 15
export const TREE_RADIUS = 6

const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|HarmonyOS/i.test(ua)
/** 手机自动走轻量规格，也可用 ?lite=1 手动指定 */
export const LITE = params.has('lite') || isMobileDevice

export type Mode = 'TREE' | 'FLOAT'
export type GestureName = 'IDLE' | 'HOVER' | 'PINCH' | 'OPEN' | 'FIST'

/**
 * 亮度倍率 —— 固定值，不再提供滑块调节（用户 2026-11-26 确认后固化）。
 * 1 = 原始亮度。
 */
export const PARTICLE_BRIGHTNESS = 0.75
export const STAR_BRIGHTNESS = 0.55
export const LIGHTS_BRIGHTNESS = 1.1
/** 雪花 —— 用户 2026-11-27 调定后固化，不再提供滑块 */
export const SNOW_COUNT = 3000
export const SNOW_BRIGHTNESS = 1.5

export interface DecorConfig {
  particleCount: number
  boxCount: number
  bellCount: number
  particleColor1: string
  boxColor1: string
  boxColor2: string
  bellColor: string
}

export const DEFAULT_CONFIG: DecorConfig = {
  particleCount: LITE ? 2200 : 6000,
  boxCount: LITE ? 90 : 220,
  bellCount: LITE ? 90 : 220,
  particleColor1: PALETTE.primary,
  boxColor1: '#b23a48',
  boxColor2: '#2e6b4f',
  bellColor: '#f2c14e',
}

export interface HandData {
  x: number
  y: number
  gesture: GestureName
  isPresent: boolean
}

export const IDLE_HAND: HandData = { x: 0.5, y: 0.5, gesture: 'IDLE', isPresent: false }

export interface PhotoItem {
  id: string
  url: string
  name?: string
}

export const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`
