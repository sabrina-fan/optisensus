import { voiceForSave, timingSummary } from './ic-dub.ts'
import type {
  PopostDraft,
  PopostEngine,
  PopostRender,
  PopostRenderManifest,
  PopostSpec,
} from './popost-types.ts'
import type { PopostCreateInput, PopostPatchInput } from './popost-client.ts'
import { isRec, num } from './popost-parse-base.ts'

export function defaultSpec(): PopostSpec {
  return {
    format: 'video',
    width: 720,
    height: 1280,
    fps: 30,
    style: 'dissolve',
    fontFamily: 'Noto Sans CJK SC',
    script: '合成竖屏场景短片',
    voice: {
      enabled: true,
      voice: 'authorized-voice-a',
      profileKey: 'synthesis-default',
      parameters: { style: 'calm' },
    },
    scenes: [
      {
        heading: '开场',
        body: '第一镜上传配音',
        narration: null,
        seconds: 1,
        visualVersionId: null,
        audioVersionId: null,
      },
      {
        heading: '收束',
        body: '第二镜自动旁白',
        narration: null,
        seconds: 1,
        visualVersionId: null,
        audioVersionId: null,
      },
    ],
  }
}

export function defaultDraft(): PopostDraft {
  return { name: '合成场景工程', spec: defaultSpec() }
}

export function draftOfDetail(detail: {
  project: { name: string }
  version: { spec: PopostSpec }
}): PopostDraft {
  return { name: detail.project.name, spec: structuredClone(detail.version.spec) }
}

function savedSpec(spec: PopostSpec) {
  return spec.dub
    ? {
        ...spec,
        voice: voiceForSave(
          spec.voice,
          spec.scenes.map((s) => s.audioVersionId),
        ),
      }
    : spec
}
export function createInputOf(draft: PopostDraft, requestKey: string): PopostCreateInput {
  return { requestKey, name: draft.name.trim(), spec: savedSpec(draft.spec) }
}

export function patchInputOf(
  detail: { project: { latestVersion: number } },
  draft: PopostDraft,
): PopostPatchInput {
  return {
    expectedVersion: detail.project.latestVersion,
    name: draft.name.trim(),
    spec: savedSpec(draft.spec),
  }
}

export function requestKeyOf(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  return `${prefix}-${random}`.slice(0, 128)
}

export function shortDigest(value: string | null | undefined, length = 12): string {
  if (!value) return '—'
  return value.length > length ? `${value.slice(0, length)}…` : value
}

export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

export function renderStatusLabel(status: PopostRender['status']): string {
  if (status === 'succeeded') return '渲染成功'
  if (status === 'failed') return '渲染失败'
  return '渲染中'
}

export function renderKindLabel(kind: PopostRender['kind']): string {
  return kind === 'preview' ? '预览' : '整片渲染'
}

export function voiceSourceLabel(source: string): string {
  if (source === 'uploaded') return '上传配音（保留原音轨）'
  if (source === 'synthesized') return '授权旁白合成'
  return '无旁白'
}

export function engineSummary(engine: PopostEngine): string {
  const license = engine.license
  if (!license.approved) return `未获许可（已阻断）：${license.basis}`
  const scope = license.internalOnly ? '仅单组织内部' : '可用于对外多租户'
  return `已获许可 · ${scope} · ${license.licenseNotice}`
}

export function engineBadge(engine: PopostEngine): string {
  return engine.license.approved ? '许可已放行' : '许可阻断'
}

type PreviewSceneFacts = {
  id: string
  heading: string
  frames: number
  seconds: number
  voiceSource: string
  audioText: string | null
  timing: string
  font: string
  renderedFonts: string
  license: string
}

export type ManifestFacts = {
  format: string
  kind: string
  engine: string
  name: string
  frames: number
  durationSeconds: number
  width: number
  height: number
  fps: number
  template: string
  checksOk: boolean
  scenes: PreviewSceneFacts[]
  fonts: string[]
  versions: { sandbox: string; ffmpeg: string; chromium: string; node: string }
  licenseNotice: string
  internalUseOnly: boolean
  outputSha256: string
  outputFileName: string
  outputBytes: number
  movieFrames: number
  movieDuration: number
  audioCodec: string
}

function rec(value: unknown): Record<string, unknown> {
  return isRec(value) ? value : {}
}

function txt(value: unknown, fallback = '—'): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

function n(value: unknown): number {
  return num(value) ?? 0
}

function sceneFacts(value: unknown): PreviewSceneFacts | undefined {
  if (!isRec(value)) return undefined
  const audio = rec(value.audio)
  const font = rec(value.font)
  const rendered = Array.isArray(font.rendered)
    ? font.rendered.filter((item): item is string => typeof item === 'string').join(', ')
    : ''
  return {
    id: txt(value.id),
    heading: txt(value.heading),
    frames: n(value.frames),
    seconds: n(value.seconds),
    voiceSource: txt(value.voiceSource, 'none'),
    timing: timingSummary(audio, value.dub),
    audioText: typeof audio.text === 'string' ? audio.text : null,
    font: txt(font.requested),
    renderedFonts: rendered || '—',
    license: txt(font.license),
  }
}

function scenesOf(manifest: PopostRenderManifest): PreviewSceneFacts[] {
  const raw = Array.isArray(manifest.scenes) ? manifest.scenes : []
  return raw
    .map((entry) => sceneFacts(entry))
    .filter((entry): entry is PreviewSceneFacts => entry !== undefined)
}

function versionsOf(manifest: PopostRenderManifest) {
  const versions = rec(manifest.versions)
  return {
    sandbox: txt(versions.sandbox),
    ffmpeg: txt(versions.ffmpeg),
    chromium: txt(versions.chromium),
    node: txt(versions.node),
  }
}

function fontsOf(manifest: PopostRenderManifest, scenes: readonly PreviewSceneFacts[]): string[] {
  const raw = Array.isArray(manifest.fonts) ? manifest.fonts : []
  const names = raw
    .map((entry) => rec(entry))
    .map((entry) => `${txt(entry.requested)} · ${txt(entry.license)}`)
  return names.length > 0 ? names : scenes.map((scene) => `${scene.font} · ${scene.license}`)
}

function checksOf(manifest: PopostRenderManifest): boolean {
  const checks = rec(manifest.checks)
  const values = Object.values(checks)
  return values.length > 0 && values.every((value) => value === true)
}

export function manifestFacts(manifest: PopostRenderManifest): ManifestFacts {
  const output = rec(manifest.output)
  const movie = rec(output.movie)
  const audio = rec(movie.audio)
  const scenes = scenesOf(manifest)
  const tool = rec(manifest.tool)
  const license = rec(manifest.license)
  const template = rec(manifest.template)
  const templateVersion =
    typeof template.version === 'number' || typeof template.version === 'string'
      ? String(template.version)
      : ''
  return {
    format: txt(manifest.format),
    kind: txt(manifest.kind),
    engine: txt(manifest.engine),
    name: txt(manifest.name),
    frames: n(manifest.frames),
    durationSeconds: n(manifest.durationSeconds),
    width: n(manifest.width),
    height: n(manifest.height),
    fps: n(manifest.fps),
    template: template.id === undefined ? '—' : `${txt(template.id)}@${templateVersion}`,
    checksOk: checksOf(manifest),
    scenes,
    fonts: fontsOf(manifest, scenes),
    versions: versionsOf(manifest),
    licenseNotice: txt(license.licenseNotice ?? tool.licenseNotice),
    internalUseOnly: tool.internalUseOnly === true,
    outputSha256: txt(output.sha256 ?? movie.sha256),
    outputFileName: txt(output.fileName ?? movie.fileName),
    outputBytes: n(output.bytes ?? movie.bytes),
    movieFrames: n(movie.frames),
    movieDuration: n(movie.durationSeconds),
    audioCodec:
      audio.codec === undefined ? '—' : `${txt(audio.codec)} ${n(audio.sampleRate)}Hz ${n(audio.channels)}ch`,
  }
}
