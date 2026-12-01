# MarryChristmastree4lsy

19.12.25

一颗可以交互的 3D 璀璨圣诞树：粒子树、飘雪、礼物盒、宝丽来相纸相册，以及基于 MediaPipe Hands 的手势控制（张掌爆开粒子、五指尖拖动转视角、OK 捏合逐张展示照片、握拳收回）。

## 本地运行

需要 Node.js 20.19+（Vite 8 要求）。

```bash
# 安装依赖
npm install

# 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 类型检查
npx tsc --noEmit

# 生产构建，产物在 dist/
npm run build

# 本地预览构建产物（http://127.0.0.1:4173）
npm run preview
```

## 主要功能

- **圣诞树**：three.js / react-three-fiber 粒子树，雪花数量固定 3000、亮度 150%，星星位于树尖。
- **相册**：上传照片存到浏览器 IndexedDB，固定 7 张宝丽来相纸环绕圣诞树漂浮并随树旋转。
- **手势控制**：摄像头 + MediaPipe Hands（lite 模型，模型文件已放在 `public/mediapipe/hands/`）。
  - 张开手掌：粒子爆开；此时移动五指可拖动旋转视角。
  - 爆开状态下 OK 捏合：相纸依次飞到镜头前放大展示。
  - 展示状态下握拳，或手离开画面：平滑收回，回到默认状态。
- **背景音乐**：进入页面后自动播放，可在面板中切换曲目。
- **访问密码**：线上版本有前端密码门；本地开发时可在 `PasswordGate.tsx` 中查看逻辑。

## 技术栈

Vite 8 + React 19 + TypeScript + three 0.187 / @react-three/fiber 9 / @react-three/postprocessing + MediaPipe Hands + IndexedDB + Web Audio，样式为手写 CSS（无 Tailwind）。

## 目录说明

```
src/
  components/   3D 场景、UI 面板、手势预览、密码门等组件
  lib/          手势识别、拖拽通道、状态机、音频、相册、纹理等工具
  App.tsx       应用入口
  main.tsx      React 挂载入口
public/
  audio/        背景音乐
  mediapipe/    MediaPipe Hands 运行时与模型文件
```

摄像头功能需要浏览器授权；首次打开时请允许摄像头访问。
