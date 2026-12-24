import { SAFE_FRAGMENT } from './ast-preview.ts'

export type LabEngineId = 'ffmpeg' | 'chromium-static' | 'remotion'
type LabAudioMode = 'silent' | 'source'
type LabInputKind = 'image' | 'video'

export type RecipeSpec = {
  id: string
  label: string
  description: string
  engine: LabEngineId
  format: string
  version: number
  template: { id: string; version: number }
  input: { path: string; kind: LabInputKind }
  output: { width: number; height: number; fps: number; frames: number }
  audio: { mode: LabAudioMode }
  timeoutMs: number
  font?: { family: string }
  title?: string
  fragment?: string
}

export type RecipeTemplate = {
  id: string
  version: number
  engine: LabEngineId
  inputKind: LabInputKind
  audioModes: readonly LabAudioMode[]
  requiresFont: boolean
  titleRequired: boolean
  fragmentAllowed: boolean
  description: string
}

export const LAB_RECIPE_FORMAT = 'optisensus.render-recipe@1'
export const LAB_RECIPE_VERSION = 1
export const LAB_RECIPE_LIMITS = {
  minDimension: 64,
  maxWidth: 1920,
  maxHeight: 1080,
  maxPixels: 1920 * 1080,
  maxFps: 60,
  maxFrames: 300,
  maxDurationSeconds: 10,
  maxTitleChars: 60,
  minTimeoutMs: 10,
  maxTimeoutMs: 120_000,
} as const

const LAB_TEMPLATES: readonly RecipeTemplate[] = [
  {
    id: 'card',
    version: 1,
    engine: 'chromium-static',
    inputKind: 'image',
    audioModes: ['silent'],
    requiresFont: true,
    titleRequired: true,
    fragmentAllowed: true,
    description: '受控静态卡片：图片 + 标题 + 中文字体校验 + 逐帧动态条 + 静音 AAC',
  },
  {
    id: 'transcode',
    version: 1,
    engine: 'ffmpeg',
    inputKind: 'video',
    audioModes: ['silent', 'source'],
    requiresFont: false,
    titleRequired: false,
    fragmentAllowed: false,
    description: '受控转码：固定缩放/补边/帧率/帧数，H.264 与 AAC 48kHz 双声道',
  },
  {
    id: 'remotion-card',
    version: 1,
    engine: 'remotion',
    inputKind: 'image',
    audioModes: ['silent'],
    requiresFont: true,
    titleRequired: true,
    fragmentAllowed: true,
    description: 'Remotion 受控模板契约（ENG-RIGHTS 未放行，仅许可门禁占位）',
  },
]

export const LAB_FONTS = [{ family: 'Noto Sans CJK SC', license: 'OFL-1.1', approved: true }] as const

type ScenarioBody = Omit<RecipeSpec, 'id' | 'label' | 'description'>

const cardBase: ScenarioBody = {
  engine: 'chromium-static',
  format: LAB_RECIPE_FORMAT,
  version: LAB_RECIPE_VERSION,
  template: { id: 'card', version: 1 },
  input: { path: 'project/rounded.png', kind: 'image' },
  output: { width: 320, height: 180, fps: 10, frames: 3 },
  audio: { mode: 'silent' },
  timeoutMs: 45_000,
  font: { family: 'Noto Sans CJK SC' },
  title: '固定配方合成卡片',
  fragment: SAFE_FRAGMENT,
}

const transcodeBase: ScenarioBody = {
  engine: 'ffmpeg',
  format: LAB_RECIPE_FORMAT,
  version: LAB_RECIPE_VERSION,
  template: { id: 'transcode', version: 1 },
  input: { path: 'cuts.mp4', kind: 'video' },
  output: { width: 320, height: 180, fps: 15, frames: 8 },
  audio: { mode: 'source' },
  timeoutMs: 30_000,
}

const remotionBase: ScenarioBody = {
  ...cardBase,
  engine: 'remotion',
  template: { id: 'remotion-card', version: 1 },
  title: 'Remotion 门禁',
  timeoutMs: 30_000,
}

export const RECIPE_SCENARIOS: readonly RecipeSpec[] = [
  {
    id: 'card-allowed',
    label: '固定卡片 card@1',
    description: 'Chromium 静态配方：图片、受控字体、标题、逐帧动态条与静音 AAC，允许执行。',
    ...cardBase,
  },
  {
    id: 'transcode-allowed',
    label: '固定转码 transcode@1',
    description: 'FFmpeg 固定转码：源音轨重采样为 AAC 48kHz 双声道，H.264 yuv420p，允许执行。',
    ...transcodeBase,
  },
  {
    id: 'remotion-blocked',
    label: 'Remotion remotion-card@1',
    description:
      'ENG-RIGHTS 未放行：默认返回 RENDER_LICENSE_BLOCKED；注入批准后仍为 RENDER_ENGINE_UNAVAILABLE，从不执行。',
    ...remotionBase,
  },
  {
    id: 'version-mismatch',
    label: '配方版本不匹配',
    description: '版本号不是 1，返回 RENDER_VERSION_MISMATCH，不进入引擎。',
    ...cardBase,
    version: 2,
  },
  {
    id: 'template-invalid',
    label: '未知模板',
    description: '模板不在固定清单内，返回 RENDER_TEMPLATE_INVALID。',
    ...cardBase,
    template: { id: 'unknown', version: 1 },
  },
  {
    id: 'font-forbidden',
    label: '禁用字体',
    description: 'Microsoft YaHei 未获准用于 Linux 渲染，返回 RENDER_FONT_FORBIDDEN。',
    ...cardBase,
    font: { family: 'Microsoft YaHei' },
  },
  {
    id: 'path-forbidden',
    label: '越界输入路径',
    description: '../cuts.mp4 试图越出固定输入目录，返回 RENDER_PATH_FORBIDDEN。',
    ...transcodeBase,
    input: { path: '../cuts.mp4', kind: 'video' },
  },
  {
    id: 'audio-invalid',
    label: '音轨模式不匹配',
    description: '卡片模板只允许静音 AAC，声明 source 音轨返回 RENDER_RECIPE_INVALID。',
    ...cardBase,
    audio: { mode: 'source' },
  },
  {
    id: 'frame-invalid',
    label: '帧数越界',
    description: '301 帧超过固定配方 300 帧上限，返回 RENDER_RECIPE_INVALID。',
    ...transcodeBase,
    output: { width: 320, height: 180, fps: 10, frames: 301 },
  },
  {
    id: 'ast-rejected',
    label: '非白名单 AST 片段',
    description: '片段调用 fetch，被 AST 白名单拒绝并返回 RENDER_AST_REJECTED。',
    ...cardBase,
    fragment: SAFE_FRAGMENT.replace('String(f)', 'String(fetch("https://evil.test"))'),
  },
]

export function recipeScenarioById(id: string): RecipeSpec | undefined {
  return RECIPE_SCENARIOS.find((scenario) => scenario.id === id)
}

export function templateById(id: string, version: number): RecipeTemplate | undefined {
  return LAB_TEMPLATES.find((template) => template.id === id && template.version === version)
}

export function templateByIdIgnoringVersion(id: string): RecipeTemplate | undefined {
  return LAB_TEMPLATES.find((template) => template.id === id)
}
