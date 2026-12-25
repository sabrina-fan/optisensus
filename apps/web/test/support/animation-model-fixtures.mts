import type { PreviewAssetSummary } from '../../lib/preview-model.ts'

export const digest = 'a'.repeat(64)

const templateDocument = {
  format: 'optisensus.animation-template@1',
  recipe: { id: 'card-motion', version: 1 },
  effect: 'motion-bar',
  title: '旧模板标题',
  font: { family: 'Noto Sans CJK SC' },
  audio: { mode: 'silent' },
}

export const recipe = {
  id: 'card-motion',
  version: 1,
  label: '卡片动效',
  description: '受控静态卡片模板',
  engine: 'chromium-static',
  renderTemplate: { id: 'card', version: 1 },
  input: { kind: 'image', contentTypes: ['image/png', 'image/jpeg'] },
  effect: { id: 'motion-bar', label: '动态进度条' },
  font: { family: 'Noto Sans CJK SC', license: 'OFL-1.1' },
  audio: { mode: 'silent' },
  timeoutMs: 45000,
  limits: {
    minDimension: 64,
    maxWidth: 1920,
    maxHeight: 1080,
    maxPixels: 2073600,
    minFps: 1,
    maxFps: 30,
    minFrames: 1,
    maxFrames: 60,
    maxDurationSeconds: 10,
    maxImageBytes: 8388608,
  },
}

export const templateSummary = {
  templateId: 'tpl_1',
  name: '合成模板',
  kind: 'editing-style',
  workbench: 'cy',
  latestVersion: 2,
  status: 'active' as const,
}

export const snapshot = {
  snapshotId: 'ans_1',
  snapshotDigest: digest,
  createdAt: '2026-12-24T00:00:00.000Z',
  createdByUserId: 'user-1',
  formatVersion: 1,
  recipe: { id: 'card-motion', version: 1, label: '卡片动效' },
  engine: 'chromium-static',
  renderTemplate: { id: 'card', version: 1 },
  effect: 'motion-bar',
  title: '旧模板标题',
  font: { family: 'Noto Sans CJK SC' },
  audio: { mode: 'silent' },
  input: {
    path: 'input/source.png',
    kind: 'image',
    asset: {
      assetId: 'ast_1',
      versionId: 'av_1',
      name: '动画合成图',
      kind: 'image',
      contentType: 'image/png',
      fileName: 'rounded.png',
      sha256: 'i'.repeat(64),
      byteSize: 1562,
    },
  },
  timeline: { width: 160, height: 90, fps: 2, frames: 2, durationSeconds: 1 },
  timeoutMs: 45000,
  template: {
    templateId: 'tpl_1',
    version: 1,
    name: '合成模板',
    kind: 'editing-style',
    snapshotHash: 'h'.repeat(64),
    snapshot: templateDocument,
  },
}

const verificationKeys = [
  'snapshotDigest',
  'manifest',
  'renderRecipeDigest',
  'recipeVersion',
  'engine',
  'templateVersion',
  'effect',
  'input',
  'timeline',
  'output',
  'outputBytes',
  'audio',
  'font',
  'fragment',
  'sandbox',
  'license',
  'storedRecord',
] as const

const consistencyKeys = [
  'sameSnapshot',
  'sameRecipe',
  'sameTemplateVersion',
  'sameEffect',
  'sameTimeline',
  'sameInput',
  'sameOutputSpec',
  'sameOutput',
  'sameVersions',
  'previewVerified',
  'finalVerified',
] as const

const allTrue = (keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, true])) as Record<string, boolean>

export const verification = {
  ok: true,
  snapshotDigest: digest,
  recipeDigest: 'r'.repeat(64),
  outputSha256: 'o'.repeat(64),
  outputBytes: 2048,
  checks: allTrue(verificationKeys),
  failures: [],
}

const timeline = { width: 160, height: 90, fps: 2, frames: 2, durationSeconds: 1 }

const manifest = {
  format: 'optisensus.render-manifest@1',
  version: 1,
  ok: true,
  recipeDigest: 'r'.repeat(64),
  engine: 'chromium-static',
  template: { id: 'card', version: 1 },
  versions: {
    recipe: 'optisensus.render-recipe@1',
    template: 'card@1',
    engine: 'chromium-static',
    engineVersion: '1',
    ffmpeg: '7',
    ffprobe: '7',
    chromium: '140',
    node: '26',
    sandbox: 'optisensus-render-sandbox@1',
  },
  input: { path: 'input/source.png', sha256: 'i'.repeat(64), bytes: 1562, kind: 'image', unchanged: true },
  font: {
    requested: 'Noto Sans CJK SC',
    rendered: ['Noto Sans CJK SC'],
    matched: true,
    fallback: false,
    approved: true,
    license: 'OFL-1.1',
  },
  output: {
    ...timeline,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    fileName: 'animation-preview.mp4',
    sha256: 'o'.repeat(64),
    bytes: 2048,
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationSeconds: 1, mode: 'silent' },
  },
  sandbox: {
    plan: {},
    runtime: {
      envKeys: [],
      scratchCleaned: true,
      stageCleaned: true,
      networkBlocked: [],
      originalUnchanged: true,
    },
  },
  checks: { recipeVersion: true },
  license: {
    engine: 'chromium-static',
    license: { approved: true, state: 'approved' },
    runtime: { implemented: true, available: true, executable: true, executed: false },
  },
}

export const render = {
  renderId: 'anr_1',
  snapshotId: 'ans_1',
  snapshotDigest: digest,
  mode: 'preview',
  recipeDigest: 'r'.repeat(64),
  outputVersionId: 'av_out_1',
  outputSha256: 'o'.repeat(64),
  outputBytes: 2048,
  fileName: 'animation-preview.mp4',
  template: { id: 'card', version: 1 },
  output: {
    ...timeline,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationSeconds: 1, mode: 'silent' },
  },
  manifest,
  verification,
  createdByUserId: 'user-1',
  createdAt: '2026-12-24T00:00:01.000Z',
  playback: {
    url: 'http://127.0.0.1/play/anr_1',
    method: 'GET',
    expiresAt: '2026-12-24T00:10:00.000Z',
    purpose: 'preview',
    versionId: 'av_out_1',
  },
}

const comparison = {
  renderId: 'anr_1',
  mode: 'preview',
  snapshotId: 'ans_1',
  snapshotDigest: digest,
  recipeDigest: 'r'.repeat(64),
  template: { id: 'card', version: 1 },
  effect: 'motion-bar',
  timeline,
  inputSha256: 'i'.repeat(64),
  outputVersionId: 'av_out_1',
  outputSha256: 'o'.repeat(64),
  outputBytes: 2048,
  verificationOk: true,
  createdAt: '2026-12-24T00:00:01.000Z',
}

export const consistency = {
  ok: true,
  snapshotId: 'ans_1',
  snapshotDigest: digest,
  recipeDigest: 'r'.repeat(64),
  template: { templateId: 'tpl_1', version: 1, snapshotHash: 'h'.repeat(64) },
  effect: 'motion-bar',
  timeline,
  checks: allTrue(consistencyKeys),
  failures: [],
  preview: comparison,
  final: { ...comparison, renderId: 'anr_2', mode: 'final', outputVersionId: 'av_out_2' },
}

export const assets: PreviewAssetSummary[] = [
  {
    id: 'ast_1',
    name: '动画合成图',
    currentVersion: {
      versionId: 'av_1',
      fileName: 'rounded.png',
      contentType: 'IMAGE/PNG',
      byteSize: 1562,
      sha256: 'i'.repeat(64),
    },
  },
  {
    id: 'ast_video',
    name: '视频素材',
    currentVersion: {
      versionId: 'av_v',
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      byteSize: 100,
      sha256: 'v'.repeat(64),
    },
  },
  { id: 'ast_empty', name: '空素材', currentVersion: null },
]
