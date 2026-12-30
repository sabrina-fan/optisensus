import {
  post,
  type Draft,
  type Plan,
  type Catalog,
  type Project,
  type Source,
} from '../../../../../../lib/hypit.ts'
import {
  personalAssetsBasePath,
  type PersonalAssetEntryView,
} from '../../../../../../lib/personal-assets-model.ts'
import { readPersonalGrant } from '../../../../../../lib/personal-assets-client.ts'
import { uploadAssetMedia } from '../../../../../../lib/remake-upload.ts'

const MAX_SOURCE_BYTES = 100 * 1024 * 1024

export type SourceReplacement =
  | { kind: 'file'; file: File }
  | { kind: 'link'; url: string }
  | { kind: 'project'; assetId: string; versionId: string }
  | { kind: 'personal'; entryId: string }

async function copyPersonalSource(project: Project, entry: PersonalAssetEntryView): Promise<Source> {
  if (!entry.file) throw new Error('个人素材缺少视频文件')
  if (entry.file.byteSize > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const base = personalAssetsBasePath(project.workspaceId)
  const grant = await readPersonalGrant(base, entry.id, 'transfer')
  if (!grant.ok) throw new Error(grant.message)
  const response = await fetch(grant.data.url, {
    method: 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error('个人视频读取失败，请稍后重试')
  const blob = await response.blob()
  if (blob.size > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const file = new File([blob], entry.file.fileName || entry.title + '.mp4', {
    type: entry.file.contentType || blob.type || 'video/mp4',
  })
  const uploaded = await uploadAssetMedia(project.workspaceId, project.projectId, file, 'video')
  if (!uploaded.ok) throw new Error(uploaded.error.message)
  return { assetId: uploaded.value.assetId, versionId: uploaded.value.versionId }
}

export async function resolveReplacement(
  project: Project,
  replacement: SourceReplacement,
  items: Catalog,
): Promise<{ source: Source; refresh: boolean }> {
  if (replacement.kind === 'project') {
    return {
      source: { assetId: replacement.assetId, versionId: replacement.versionId },
      refresh: false,
    }
  }
  if (replacement.kind === 'personal') {
    const entry = items.personalVideos.find((item) => item.id === replacement.entryId)
    if (!entry) throw new Error('个人视频不存在或已更新，请重新选择')
    return { source: await copyPersonalSource(project, entry), refresh: true }
  }
  if (replacement.kind === 'link') {
    const response = await post<{ source: Source }>(project, 'import', { url: replacement.url })
    return { source: response.source, refresh: true }
  }
  if (replacement.file.size > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const uploaded = await uploadAssetMedia(project.workspaceId, project.projectId, replacement.file, 'video')
  if (!uploaded.ok) throw new Error(uploaded.error.message)
  return {
    source: { assetId: uploaded.value.assetId, versionId: uploaded.value.versionId },
    refresh: true,
  }
}

type AnalysisInput = {
  project: Project
  source: Source
  draft: Draft
  run: string
  signal: AbortSignal
}

function analysisBody(draft: Draft, source: Source, run: string) {
  return {
    source,
    brief: draft.brief,
    targetSeconds: draft.targetSeconds,
    language: draft.language,
    mode: draft.mode,
    vision: draft.vision,
    director: draft.director,
    ...(draft.language ? { speech: draft.speech, speechVersion: draft.speechVersion ?? undefined } : {}),
    run,
  }
}

export function requestAnalysis({ project, source, draft, run, signal }: AnalysisInput) {
  return post<{ plan?: Plan; stage?: string }>(project, 'analyze', analysisBody(draft, source, run), {
    signal,
  })
}

export function writeCanvas(
  project: Project,
  plan: Plan,
  source: Source,
  { canvasId, expectedVersion }: { canvasId: string; expectedVersion: number | undefined },
  result: NonNullable<Draft['task']>['result'],
) {
  return post<{ canvas: { name: string } }>(project, 'canvas', {
    ...plan,
    source,
    canvasId,
    expectedVersion,
    result: result && { assetId: result.assetId, versionId: result.version.versionId },
  })
}
