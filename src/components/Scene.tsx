import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import * as THREE from 'three'
import CameraRig from './CameraRig'
import EnvSetup from './EnvSetup'
import ParticleTree from './ParticleTree'
import Decorations from './Decorations'
import PolaroidFrames from './PolaroidFrames'
import Snow from './Snow'
import TreeBase from './TreeBase'
import Star from './Star'
import Lights from './Lights'
import { LITE, LIGHTS_BRIGHTNESS, PALETTE, PARTICLE_BRIGHTNESS, STAR_BRIGHTNESS, TREE_HEIGHT, type DecorConfig, type HandData, type Mode, type PhotoItem } from '../lib/config'

interface Props {
  mode: Mode
  config: DecorConfig
  hand: HandData
  photos: PhotoItem[]
  pointer: { x: number; y: number }
  pressing: boolean
  onPressChange: (pressing: boolean) => void
  onHoverPhoto: (hovering: boolean) => void
}

export default function Scene({
  mode,
  config,
  hand,
  photos,
  pointer,
  pressing,
  onPressChange,
  onHoverPhoto,
}: Props) {
  return (
    <Canvas
      camera={{ position: [0, 3.2, 27], fov: 45, near: 0.1, far: 240 }}
      gl={{
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.15,
      }}
      dpr={[1, LITE ? 1.5 : 2]}
    >
      <color attach="background" args={[PALETTE.bg]} />
      <EnvSetup intensity={0.42} />

      <ambientLight intensity={0.55} color="#44608f" />
      <pointLight position={[9, 13, 9]} intensity={110} distance={52} decay={2} color="#ffd9a0" />
      <pointLight position={[-11, 7, -9]} intensity={80} distance={52} decay={2} color="#9fd8ff" />
      <pointLight position={[0, -9, 7]} intensity={40} distance={38} decay={2} color="#ff5964" />
      <pointLight position={[0, 3, 16]} intensity={55} distance={40} decay={2} color="#fff0d0" />
      <hemisphereLight args={['#2a3b63', '#070b18', 0.6]} />

      <CameraRig onPressChange={onPressChange} />

      <ParticleTree
        mode={mode}
        count={config.particleCount}
        color1={config.particleColor1}
        brightness={PARTICLE_BRIGHTNESS}
        hand={hand}
        pressing={pressing}
      />

      <Lights mode={mode} brightness={LIGHTS_BRIGHTNESS} />

      <Decorations
        mode={mode}
        boxCount={config.boxCount}
        bellCount={config.bellCount}
        boxColor1={config.boxColor1}
        boxColor2={config.boxColor2}
        bellColor={config.bellColor}
      />

      <TreeBase mode={mode} />

      {/* 星星外接半径 0.86，最低的外顶点在中心下方 0.696；
          树尖在 TREE_HEIGHT/2，偏移 0.72 时星星底尖正好贴住树尖（原 1.12 有明显空隙） */}
      <Star mode={mode} position={[0, TREE_HEIGHT / 2 + 0.72, 0]} brightness={STAR_BRIGHTNESS} />

      {/* 上传照片只进宝丽来相纸（2026-11-30 用户要求：不要在树外另生成独立照片墙）。
          PhotoWall 组件文件保留但不再挂载，捏合切照片随之停用，PINCH 仍保留手势上报。 */}
      <PolaroidFrames photos={photos} />

      <Snow />

      {!LITE && (
        <EffectComposer enableNormalPass={false}>
          <Bloom
            intensity={0.9}
            luminanceThreshold={0.18}
            luminanceSmoothing={0.32}
            mipmapBlur
            radius={0.72}
          />
        </EffectComposer>
      )}
    </Canvas>
  )
}
