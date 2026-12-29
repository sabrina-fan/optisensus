import {
  fetchJmRemakePreview,
  jmGenerationErrorInfo,
  remakeJmGeneration,
  replaceJmGeneration,
  stopJmGeneration,
  submitJmGeneration,
  type GenerationRemakeInput,
} from '../../../../../../lib/jm-generation-client.ts'
import type {
  JmGenerationMode,
  JmGenerationView,
  JmRemakePreview,
} from '../../../../../../lib/jm-generation-types.ts'
import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import { issueSegmentTransferGrant } from '../../../../../../lib/jm-review-client.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'
import {
  attemptNotice,
  downloadFailureNotice,
  downloadNotice,
  failureNotice,
  remakeFailureNotice,
  remakePreviewNotice,
  remakeSuccessNotice,
  stopNotice,
  type NarrationGenerationNotice,
} from './narration-generation-notice.ts'

export type GenerationOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: (background?: boolean) => Promise<void> | void
}

type GenerationDataState = {
  data: JmGenerationView | null
  setData: (view: JmGenerationView) => void
  reload: () => void
}

export type GenerationActionDeps = {
  cny?: boolean
  options: GenerationOptions
  dataState: GenerationDataState
  taskId: string
  scope: AuthoringScope
  keys: Map<string, string>
  action: string | null
  stopReason: string
  setNotice: (notice: NarrationGenerationNotice | null) => void
  setAction: (action: string | null) => void
  setStopReason: (reason: string) => void
  setRemakePreview: (preview: JmRemakePreview | null) => void
}

type KeyMode = JmGenerationMode | 'remake'

function newKey(): string {
  const id =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `web-gen:${id}`
}

function mapKey(deps: GenerationActionDeps, mode: KeyMode, segmentIndex: number): string {
  return [deps.taskId, deps.options.currentTask?.round_key ?? '', mode, segmentIndex].join('\0')
}

function takeKey(deps: GenerationActionDeps, mode: KeyMode, segmentIndex: number): string {
  const key = mapKey(deps, mode, segmentIndex)
  const existing = deps.keys.get(key)
  if (existing !== undefined) return existing
  const created = newKey()
  deps.keys.set(key, created)
  return created
}

function dropKey(deps: GenerationActionDeps, mode: KeyMode, segmentIndex: number): void {
  deps.keys.delete(mapKey(deps, mode, segmentIndex))
}

function trackedRequest<T>(
  request: Promise<T>,
  deps: GenerationActionDeps,
  mode: KeyMode,
  segmentIndex: number,
): Promise<T> {
  return request.then(
    (result) => {
      dropKey(deps, mode, segmentIndex)
      return result
    },
    (error: unknown) => {
      if (jmGenerationErrorInfo(error).status !== 0) dropKey(deps, mode, segmentIndex)
      throw error
    },
  )
}

function expectedTaskVersion(data: JmGenerationView | null, task: JmTask | null): number {
  return Math.max(data?.taskVersion ?? 0, task?.version ?? 0, 1)
}

function blocked(deps: GenerationActionDeps): boolean {
  return (
    !deps.options.canWrite ||
    deps.options.busy ||
    deps.action !== null ||
    deps.scope.busy ||
    deps.taskId.length === 0
  )
}

async function syncChanged(options: GenerationOptions): Promise<void> {
  await Promise.resolve(options.onChanged()).catch(() => undefined)
}

async function failAction(deps: GenerationActionDeps, error: unknown): Promise<void> {
  const info = jmGenerationErrorInfo(error)
  deps.setNotice(failureNotice(info.status, info.message))
  deps.dataState.reload()
  await syncChanged(deps.options)
}

export function runSubmit(
  deps: GenerationActionDeps,
  mode: JmGenerationMode,
  segmentIndex: number,
  expectedPriceVersion?: string,
): void {
  if (blocked(deps)) return
  const request = mode === 'generate' ? submitJmGeneration : replaceJmGeneration
  void runAuthoringTask({
    scope: deps.scope,
    key: `${mode}-${segmentIndex}`,
    exclusive: true,
    start: () => {
      deps.setAction(`${mode}-${segmentIndex}`)
      deps.setNotice(null)
    },
    work: () => {
      const idempotencyKey = takeKey(deps, mode, segmentIndex)
      const input = {
        ...(expectedPriceVersion ? { expectedPriceVersion } : {}),
        segmentIndex,
        expectedVersion: expectedTaskVersion(deps.dataState.data, deps.options.currentTask),
        idempotencyKey,
      }
      return trackedRequest(
        request(deps.options.workspaceId, deps.options.projectId, deps.taskId, input),
        deps,
        mode,
        segmentIndex,
      )
    },
    success: async (result) => {
      deps.dataState.setData(result.generation)
      deps.setNotice(attemptNotice(result.attempt, result.replayed, mode))
      await syncChanged(deps.options)
    },
    failure: (error) => failAction(deps, error),
    finish: () => deps.setAction(null),
  })
}

export function runStop(deps: GenerationActionDeps): void {
  if (blocked(deps) || deps.dataState.data?.stopped === true) return
  const reason = deps.stopReason.trim()
  const input = reason.length > 0 ? { reason } : {}
  void runAuthoringTask({
    scope: deps.scope,
    key: 'stop',
    exclusive: true,
    start: () => {
      deps.setAction('stop')
      deps.setNotice(null)
    },
    work: () => stopJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input),
    success: async (result) => {
      deps.dataState.setData(result.generation)
      deps.setStopReason('')
      deps.setNotice(stopNotice(result.generation.stopReason, result.generation.activeJimeng))
      await syncChanged(deps.options)
    },
    failure: (error) => failAction(deps, error),
    finish: () => deps.setAction(null),
  })
}

function previewBlocked(deps: GenerationActionDeps): boolean {
  return deps.options.busy || deps.action !== null || deps.scope.busy || deps.taskId.length === 0
}

export function runPreviewRemake(deps: GenerationActionDeps, segmentIndex: number): void {
  if (previewBlocked(deps)) return
  void runAuthoringTask({
    scope: deps.scope,
    key: `remake-preview-${segmentIndex}`,
    exclusive: true,
    start: () => {
      deps.setAction(`remake-preview-${segmentIndex}`)
      deps.setNotice(null)
    },
    work: () =>
      fetchJmRemakePreview(deps.options.workspaceId, deps.options.projectId, deps.taskId, segmentIndex),
    success: (preview) => {
      deps.setRemakePreview(preview)
      deps.setNotice(remakePreviewNotice(preview, deps.cny))
    },
    failure: (error) => failAction(deps, error),
    finish: () => deps.setAction(null),
  })
}

export function runCancelRemake(deps: GenerationActionDeps, segmentIndex: number): void {
  if (deps.options.busy || deps.action !== null || deps.scope.busy) return
  dropKey(deps, 'remake', segmentIndex)
  deps.setRemakePreview(null)
  deps.setNotice(null)
}

export function runConfirmRemake(deps: GenerationActionDeps, preview: JmRemakePreview): void {
  if (blocked(deps) || !preview.eligible) return
  const segmentIndex = preview.segmentIndex
  void runAuthoringTask({
    scope: deps.scope,
    key: `remake-${segmentIndex}`,
    exclusive: true,
    start: () => {
      deps.setAction(`remake-${segmentIndex}`)
      deps.setNotice(null)
    },
    work: () => {
      const idempotencyKey = takeKey(deps, 'remake', segmentIndex)
      const input: GenerationRemakeInput = {
        segmentIndex,
        expectedVersion: preview.taskVersion,
        idempotencyKey,
        previewSignature: preview.previewSignature,
      }
      return trackedRequest(
        remakeJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input),
        deps,
        'remake',
        segmentIndex,
      )
    },
    success: async (result) => {
      deps.setRemakePreview(null)
      deps.dataState.setData(result.generation)
      deps.setNotice(remakeSuccessNotice(result.attempt))
      await syncChanged(deps.options)
    },
    failure: async (error) => {
      const info = jmGenerationErrorInfo(error)
      deps.setNotice(remakeFailureNotice(segmentIndex, info))
      if (info.status !== 0) {
        deps.setRemakePreview(null)
        deps.dataState.reload()
        await syncChanged(deps.options)
      }
    },
    finish: () => deps.setAction(null),
  })
}

async function downloadSegmentArchive(
  deps: GenerationActionDeps,
  segmentIndex: number,
  versionNumber: number | null,
): Promise<{ blob: Blob; fileName: string }> {
  const grant = await issueSegmentTransferGrant(
    deps.options.workspaceId,
    deps.options.projectId,
    deps.taskId,
    segmentIndex - 1,
  )
  const response = await fetch(grant.url, { method: grant.method, cache: 'no-store' })
  if (!response.ok) throw new Error(`成片文件下载失败（${response.status}）`)
  return {
    blob: await response.blob(),
    fileName: `segment-${segmentIndex}-v${versionNumber ?? 'current'}.mp4`,
  }
}

export function runDownloadSegment(
  deps: GenerationActionDeps,
  segmentIndex: number,
  versionNumber: number | null,
): void {
  if (previewBlocked(deps)) return
  void runAuthoringTask({
    scope: deps.scope,
    key: `download-${segmentIndex}`,
    exclusive: true,
    start: () => {
      deps.setAction(`download-${segmentIndex}`)
      deps.setNotice(null)
    },
    work: () => downloadSegmentArchive(deps, segmentIndex, versionNumber),
    success: ({ blob, fileName }) => {
      const blobUrl = URL.createObjectURL(blob)
      triggerBrowserDownload(blobUrl, fileName)
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
      deps.setNotice(downloadNotice(segmentIndex, fileName))
    },
    failure: (error) =>
      deps.setNotice(downloadFailureNotice(segmentIndex, jmGenerationErrorInfo(error).message)),
    finish: () => deps.setAction(null),
  })
}
