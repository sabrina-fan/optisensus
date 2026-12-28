import {
  fetchJmRemakePreview,
  jmGenerationErrorInfo,
  refreshJmGeneration,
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
import {
  attemptNotice,
  downloadFailureNotice,
  downloadNotice,
  failureNotice,
  refreshNotice,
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
  onChanged: () => Promise<void> | void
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

function mapKey(mode: KeyMode, segmentIndex: number): string {
  return `${mode}:${segmentIndex}`
}

function takeKey(keys: Map<string, string>, mode: KeyMode, segmentIndex: number): string {
  const key = mapKey(mode, segmentIndex)
  const existing = keys.get(key)
  if (existing !== undefined) return existing
  const created = newKey()
  keys.set(key, created)
  return created
}

function dropKey(keys: Map<string, string>, mode: KeyMode, segmentIndex: number): void {
  keys.delete(mapKey(mode, segmentIndex))
}

function expectedTaskVersion(data: JmGenerationView | null, task: JmTask | null): number {
  return Math.max(data?.taskVersion ?? 0, task?.version ?? 0, 1)
}

function blocked(deps: GenerationActionDeps): boolean {
  return !deps.options.canWrite || deps.options.busy || deps.action !== null || deps.taskId.length === 0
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

export function runSubmit(deps: GenerationActionDeps, mode: JmGenerationMode, segmentIndex: number): void {
  if (blocked(deps)) return
  const idempotencyKey = takeKey(deps.keys, mode, segmentIndex)
  deps.setAction(`${mode}-${segmentIndex}`)
  deps.setNotice(null)
  const request = mode === 'generate' ? submitJmGeneration : replaceJmGeneration
  const input = {
    segmentIndex,
    expectedVersion: expectedTaskVersion(deps.dataState.data, deps.options.currentTask),
    idempotencyKey,
  }
  void request(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      dropKey(deps.keys, mode, segmentIndex)
      deps.dataState.setData(result.generation)
      deps.setNotice(attemptNotice(result.attempt, result.replayed, mode))
      await syncChanged(deps.options)
    })
    .catch(async (error: unknown) => {
      if (jmGenerationErrorInfo(error).status !== 0) dropKey(deps.keys, mode, segmentIndex)
      await failAction(deps, error)
    })
    .finally(() => {
      deps.setAction(null)
    })
}

export function runRefresh(deps: GenerationActionDeps, attemptId?: string): void {
  if (blocked(deps)) return
  deps.setAction(`refresh-${attemptId ?? 'latest'}`)
  deps.setNotice(null)
  const input = attemptId === undefined ? {} : { attemptId }
  void refreshJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      deps.dataState.setData(result.generation)
      deps.setNotice(refreshNotice(result.attempt))
      await syncChanged(deps.options)
    })
    .catch((error: unknown) => failAction(deps, error))
    .finally(() => {
      deps.setAction(null)
    })
}

export function runStop(deps: GenerationActionDeps): void {
  if (blocked(deps) || deps.dataState.data?.stopped === true) return
  deps.setAction('stop')
  deps.setNotice(null)
  const reason = deps.stopReason.trim()
  const input = reason.length > 0 ? { reason } : {}
  void stopJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      deps.dataState.setData(result.generation)
      deps.setStopReason('')
      deps.setNotice(stopNotice(result.generation.stopReason))
      await syncChanged(deps.options)
    })
    .catch((error: unknown) => failAction(deps, error))
    .finally(() => {
      deps.setAction(null)
    })
}

function previewBlocked(deps: GenerationActionDeps): boolean {
  return deps.options.busy || deps.action !== null || deps.taskId.length === 0
}

export function runPreviewRemake(deps: GenerationActionDeps, segmentIndex: number): void {
  if (previewBlocked(deps)) return
  deps.setAction(`remake-preview-${segmentIndex}`)
  deps.setNotice(null)
  void fetchJmRemakePreview(deps.options.workspaceId, deps.options.projectId, deps.taskId, segmentIndex)
    .then((preview) => {
      deps.setRemakePreview(preview)
      deps.setNotice(remakePreviewNotice(preview, deps.cny))
    })
    .catch((error: unknown) => failAction(deps, error))
    .finally(() => {
      deps.setAction(null)
    })
}

export function runCancelRemake(deps: GenerationActionDeps, segmentIndex: number): void {
  if (deps.options.busy || deps.action !== null) return
  dropKey(deps.keys, 'remake', segmentIndex)
  deps.setRemakePreview(null)
  deps.setNotice(null)
}

export function runConfirmRemake(deps: GenerationActionDeps, preview: JmRemakePreview): void {
  if (blocked(deps) || !preview.eligible) return
  const segmentIndex = preview.segmentIndex
  const idempotencyKey = takeKey(deps.keys, 'remake', segmentIndex)
  deps.setAction(`remake-${segmentIndex}`)
  deps.setNotice(null)
  const input: GenerationRemakeInput = {
    segmentIndex,
    expectedVersion: preview.taskVersion,
    idempotencyKey,
    previewSignature: preview.previewSignature,
  }
  void remakeJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      dropKey(deps.keys, 'remake', segmentIndex)
      deps.setRemakePreview(null)
      deps.dataState.setData(result.generation)
      deps.setNotice(remakeSuccessNotice(result.attempt))
      await syncChanged(deps.options)
    })
    .catch(async (error: unknown) => {
      const info = jmGenerationErrorInfo(error)
      deps.setNotice(remakeFailureNotice(segmentIndex, info))
      if (info.status !== 0) {
        dropKey(deps.keys, 'remake', segmentIndex)
        deps.setRemakePreview(null)
        deps.dataState.reload()
        await syncChanged(deps.options)
      }
    })
    .finally(() => {
      deps.setAction(null)
    })
}

async function downloadSegmentAction(
  deps: GenerationActionDeps,
  segmentIndex: number,
  versionNumber: number | null,
): Promise<void> {
  try {
    const grant = await issueSegmentTransferGrant(
      deps.options.workspaceId,
      deps.options.projectId,
      deps.taskId,
      segmentIndex - 1,
    )
    const response = await fetch(grant.url, { method: grant.method, cache: 'no-store' })
    if (!response.ok) throw new Error(`成片文件下载失败（${response.status}）`)
    const blobUrl = URL.createObjectURL(await response.blob())
    const fileName = `segment-${segmentIndex}-v${versionNumber ?? 'current'}.mp4`
    triggerBrowserDownload(blobUrl, fileName)
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
    deps.setNotice(downloadNotice(segmentIndex, fileName))
  } catch (error: unknown) {
    deps.setNotice(downloadFailureNotice(segmentIndex, jmGenerationErrorInfo(error).message))
  } finally {
    deps.setAction(null)
  }
}

export function runDownloadSegment(
  deps: GenerationActionDeps,
  segmentIndex: number,
  versionNumber: number | null,
): void {
  if (previewBlocked(deps)) return
  deps.setAction(`download-${segmentIndex}`)
  deps.setNotice(null)
  void downloadSegmentAction(deps, segmentIndex, versionNumber)
}
