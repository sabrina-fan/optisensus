import {
  fetchJmRemakePreview,
  generationRejected,
  jmGenerationErrorInfo,
  stopJmGeneration,
} from '../../../../../../lib/jm-generation-client.ts'
import {
  cancelNarrationRemake,
  generationKeys,
  remakeNarrationGeneration,
  submitNarrationGeneration,
} from '../../../../../../lib/narration-generation-api.ts'
import type {
  JmGenerationMode,
  JmGenerationView,
  JmRemakePreview,
} from '../../../../../../lib/jm-generation-types.ts'
import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import { downloadSegmentArchive } from '../../../../../../lib/jm-downloads.ts'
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
  options: GenerationOptions
  dataState: GenerationDataState
  taskId: string
  scope: AuthoringScope
  keys: ReturnType<typeof generationKeys>
  action: string | null
  stopReason: string
  setNotice: (notice: NarrationGenerationNotice | null) => void
  setAction: (action: string | null) => void
  setStopReason: (reason: string) => void
  setRemakePreview: (preview: JmRemakePreview | null) => void
}

function generationTarget(deps: GenerationActionDeps) {
  return {
    workspaceId: deps.options.workspaceId,
    projectId: deps.options.projectId,
    taskId: deps.taskId,
    task: deps.options.currentTask,
    generationVersion: deps.dataState.data?.taskVersion ?? 0,
    keys: deps.keys,
  }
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
  void runAuthoringTask({
    scope: deps.scope,
    key: `${mode}-${segmentIndex}`,
    exclusive: true,
    start: () => {
      deps.setAction(`${mode}-${segmentIndex}`)
      deps.setNotice(null)
    },
    work: () => submitNarrationGeneration(generationTarget(deps), mode, segmentIndex, expectedPriceVersion),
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
      deps.setNotice(remakePreviewNotice(preview))
    },
    failure: (error) => failAction(deps, error),
    finish: () => deps.setAction(null),
  })
}

export function runCancelRemake(deps: GenerationActionDeps, segmentIndex: number): void {
  if (deps.options.busy || deps.action !== null || deps.scope.busy) return
  cancelNarrationRemake(generationTarget(deps), segmentIndex)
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
    work: () => remakeNarrationGeneration(generationTarget(deps), preview),
    success: async (result) => {
      deps.setRemakePreview(null)
      deps.dataState.setData(result.generation)
      deps.setNotice(remakeSuccessNotice(result.attempt))
      await syncChanged(deps.options)
    },
    failure: async (error) => {
      const info = jmGenerationErrorInfo(error)
      deps.setNotice(remakeFailureNotice(segmentIndex, info))
      if (generationRejected(error)) {
        deps.setRemakePreview(null)
        deps.dataState.reload()
        await syncChanged(deps.options)
      }
    },
    finish: () => deps.setAction(null),
  })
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
    work: (lease) =>
      downloadSegmentArchive(
        {
          ...generationTarget(deps),
          generation: deps.dataState.data,
          isCurrent: () => deps.scope.isActive(lease),
        },
        segmentIndex,
        versionNumber,
      ),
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
