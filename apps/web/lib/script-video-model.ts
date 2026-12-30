import type { ScriptCreateInput, ScriptPatchInput, ScriptPreviewInput } from './script-video-client.ts'
import { isRec, num, str } from './script-video-parse-base.ts'
import type {
  ScriptArchive,
  ScriptCopyDetail,
  ScriptModelProfile,
  ScriptRenderView,
  ScriptRow,
  ScriptRowSetting,
  ScriptSettings,
  ScriptTaskView,
  ScriptVideoQuality,
} from './script-video-types.ts'

export const SCRIPT_VIDEO_QUALITIES: readonly ScriptVideoQuality[] = ['480p', '720p', '1080p']

export type ScriptVideoDraft = {
  name: string
  scriptsText: string
  rowSettings: ScriptRowSetting[]
  settings: ScriptSettings
}

export function draftOfDetail(detail: ScriptCopyDetail): ScriptVideoDraft {
  return {
    name: detail.version.name,
    scriptsText: detail.scriptsText,
    rowSettings: detail.version.rows.map((row) => ({
      ratio: row.ratio,
      seconds: row.seconds,
      title: row.title,
    })),
    settings: { ...detail.version.settings },
  }
}

export function previewInputOf(draft: ScriptVideoDraft): ScriptPreviewInput {
  return {
    scriptsText: draft.scriptsText,
    rowSettings: draft.rowSettings,
    settings: draft.settings,
  }
}

export function createInputOfExample(input: {
  requestKey: string
  name: string
  exampleId: string
}): ScriptCreateInput {
  return { requestKey: input.requestKey, name: input.name, sourceExampleId: input.exampleId }
}

export function patchInputOf(
  detail: ScriptCopyDetail,
  draft: ScriptVideoDraft,
  requestKey: string,
): ScriptPatchInput {
  return {
    expectedVersion: detail.copy.latestVersion,
    requestKey,
    name: draft.name,
    scriptsText: draft.scriptsText,
    rowSettings: draft.rowSettings,
    settings: draft.settings,
  }
}

export function rowSettingAt(rowSettings: readonly ScriptRowSetting[], index: number): ScriptRowSetting {
  return rowSettings[index] ?? {}
}

export function effectiveTitle(row: ScriptRow, setting: ScriptRowSetting): string {
  return setting.title !== undefined && setting.title.trim().length > 0 ? setting.title : row.title
}

// 保存接口只接收 profileKey，跨用途重名时不能按列表顺序选一个。
export function uniqueVideoProfiles(profiles: ScriptModelProfile[]) {
  const counts = new Map<string, number>()
  for (const { profileKey } of profiles) counts.set(profileKey, (counts.get(profileKey) ?? 0) + 1)
  return profiles.filter(({ profileKey }) => counts.get(profileKey) === 1)
}

export function supportsQuality(profile: ScriptModelProfile | undefined, quality: ScriptVideoQuality) {
  return !profile?.resolutions.length || profile.resolutions.includes(quality)
}

export function profileLabel(profile: ScriptModelProfile): string {
  const state = profile.available ? '' : '（不可用）'
  return `${profile.displayName} · ${profile.modelId}${state}`
}

export function taskKindLabel(kind: ScriptTaskView['kind']): string {
  return kind === 'storyboard' ? 'AI 分镜' : '视频生成'
}

export function taskStatusLabel(status: ScriptTaskView['status']): string {
  if (status === 'stop_requested') return '已请求停止'
  if (status === 'stopped') return '已停止 · 未送单'
  if (status === 'cancelled') return '已取消'
  if (status === 'succeeded') return '成功'
  if (status === 'failed') return '失败'
  return '等待中'
}

export function renderStatusLabel(status: ScriptRenderView['status']): string {
  if (status === 'succeeded') return '渲染成功'
  if (status === 'failed') return '渲染失败'
  return '渲染中'
}

export function archiveStatusLabel(status: ScriptArchive['status']): string {
  if (status === 'complete') return '归档完成'
  if (status === 'partial_failure') return '归档部分失败'
  return '归档中'
}

export function failedTasksOf(tasks: readonly ScriptTaskView[]): ScriptTaskView[] {
  return tasks.filter((task) => task.status === 'failed')
}

export function shortDigest(value: string | null | undefined, length = 12): string {
  if (!value) return '—'
  return value.length > length ? `${value.slice(0, length)}…` : value
}

export type RenderManifestFacts = {
  format: string | null
  engine: string | null
  width: number | null
  height: number | null
  frames: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  sha256: string | null
  bytes: number | null
  sandboxClean: boolean
}

function recOrEmpty(value: unknown): Record<string, unknown> {
  return isRec(value) ? value : {}
}

function textFact(value: unknown): string | null {
  return str(value) ?? null
}

function numberFact(value: unknown): number | null {
  return num(value) ?? null
}

function checksOkOf(manifest: Record<string, unknown>): boolean {
  const checks = recOrEmpty(manifest.checks)
  return Object.keys(checks).length > 0 && Object.values(checks).every((value) => value === true)
}

function runtimeClean(runtime: Record<string, unknown>): boolean {
  const networkBlocked = Array.isArray(runtime.networkBlocked) ? runtime.networkBlocked : undefined
  return (
    runtime.scratchCleaned === true &&
    runtime.stageCleaned === true &&
    runtime.originalUnchanged === true &&
    networkBlocked !== undefined &&
    networkBlocked.length === 0
  )
}

function sandboxCleanOf(manifest: Record<string, unknown>): boolean {
  if (!checksOkOf(manifest)) return false
  return runtimeClean(recOrEmpty(recOrEmpty(manifest.sandbox).runtime))
}

export function manifestFacts(manifest: Record<string, unknown>): RenderManifestFacts {
  const output = recOrEmpty(manifest.output)
  const audio = recOrEmpty(output.audio)
  return {
    format: textFact(manifest.format),
    engine: textFact(manifest.engine),
    width: numberFact(output.width),
    height: numberFact(output.height),
    frames: numberFact(output.frames),
    fps: numberFact(output.fps),
    videoCodec: textFact(output.videoCodec),
    audioCodec: textFact(audio.codec),
    sha256: textFact(output.sha256),
    bytes: numberFact(output.bytes),
    sandboxClean: sandboxCleanOf(manifest),
  }
}
