import type { WorkbenchRole } from './access-policy.js'
import type { EditorSnapshot } from './editor/types.js'
import { SoundError } from './sound/errors.js'
import type { SoundScope, SoundTimeline } from './sound/types.js'
import { round6, validTimeline } from './sound/values.js'

export type SoundRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type SoundHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkbenchRole
  canWrite: boolean
}

export function soundScopeOf(scope: SoundHttpScope): SoundScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function editorTimelineOf(snapshot: EditorSnapshot): SoundTimeline {
  const { source } = snapshot
  const timeline: SoundTimeline = {
    assetId: source.asset.assetId,
    versionId: source.asset.versionId,
    name: source.asset.name,
    fileName: source.asset.fileName,
    sha256: source.asset.sha256,
    byteSize: source.asset.byteSize,
    width: source.width,
    height: source.height,
    fps: source.fps,
    frameCount: source.frameCount,
    durationSeconds: round6(source.frameCount / source.fps),
  }
  if (!validTimeline(timeline)) {
    throw new SoundError('SOUND_MEDIA_INVALID', '工程源视频时间线无效')
  }
  return timeline
}

export function soundRevisionParam(raw: string): number {
  if (!/^\d{1,9}$/u.test(raw)) throw new SoundError('SOUND_INVALID_INPUT', '音效修订编号不合法')
  const revision = Number(raw)
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new SoundError('SOUND_INVALID_INPUT', '音效修订编号不合法')
  }
  return revision
}

export function soundExportIdParam(raw: string): string {
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(raw)) {
    throw new SoundError('SOUND_INVALID_INPUT', '导出编号不合法')
  }
  return raw
}
