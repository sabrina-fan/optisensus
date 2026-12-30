import type { RenderEngineId } from './license.ts'

export type RenderAudioMode = 'silent' | 'source'
export type RenderInputKind = 'image' | 'video'

export type RenderTemplate = {
  id: string
  version: number
  engine: RenderEngineId
  inputKind: RenderInputKind
  audioModes: readonly RenderAudioMode[]
  requiresFont: boolean
  titleRequired: boolean
  fragmentAllowed: boolean
  description: string
}

export const RENDER_TEMPLATES: readonly RenderTemplate[] = [
  {
    id: 'card',
    version: 1,
    engine: 'chromium-static',
    inputKind: 'image',
    audioModes: ['silent', 'source'],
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

export function findRenderTemplate(id: string, version: number): RenderTemplate | undefined {
  return RENDER_TEMPLATES.find((template) => template.id === id && template.version === version)
}

export function findRenderTemplateById(id: string): RenderTemplate | undefined {
  return RENDER_TEMPLATES.find((template) => template.id === id)
}

export function templateVersionLabel(template: RenderTemplate): string {
  return `${template.id}@${template.version}`
}

export type FontManifestEntry = {
  family: string
  license: string
  source: string
  approved: boolean
}

export const RENDER_FONT_MANIFEST: readonly FontManifestEntry[] = [
  {
    family: 'Noto Sans CJK SC',
    license: 'OFL-1.1',
    source: 'Linux 渲染镜像 fonts-noto-cjk（macOS 本机验收回退系统 CJK 字体）',
    approved: true,
  },
]

// 仅允许 macOS 本机验收的系统中文字体及其本地化名称。
export const MACOS_CJK_FALLBACKS: ReadonlySet<string> = new Set([
  'PingFang SC',
  '蘋方-簡',
  '苹方-简',
  'Hiragino Sans GB',
  'ヒラギノ角ゴ 簡体中文',
])

export function fontManifestEntry(family: string): FontManifestEntry | undefined {
  return RENDER_FONT_MANIFEST.find((entry) => entry.family === family)
}
