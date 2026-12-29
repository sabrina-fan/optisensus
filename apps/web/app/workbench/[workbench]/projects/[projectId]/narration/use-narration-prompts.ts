'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  completeFirstSegmentUpload,
  createFirstSegmentUpload,
  errorMessageOf,
  extractNarrationTailFrame,
  fetchNarrationPrompts,
  fetchTailFrameReadGrant,
  saveNarrationPrompts,
} from '../../../../../../lib/narration-client.ts'
import { uploadParts } from '../../../../../../lib/narration-upload.ts'
import { sha256OfBlob } from '../../../../../../lib/upload-stream.ts'
import type { NarrationDraftPrompts } from '../../../../../../lib/narration-draft-types.ts'
import type {
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationNotice,
} from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask, type AuthoringLease, type AuthoringScope } from './authoring-scope.ts'
import { usePromptValues } from './use-prompt-values.ts'
import { useLatestRequest } from './use-latest-request.ts'

export type PromptsOptions = {
  actor: string
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  canWrite: boolean
  currentTask: JmTask | null
  setCurrentTask: (task: JmTask | null) => void
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onPersisted?: (task: JmTask) => void
}

export type NarrationPromptsState = {
  pendingPromptEdits: boolean
  promptLoadError: string | null
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  previewUrl: string | null
  setShootingMode: (mode: JmShootingMode) => void
  setWardrobe: (value: string) => void
  setPromptDraft: (index: number, value: string) => void
  applyDraftSnapshot: (taskId: string, taskVersion: number, prompts: NarrationDraftPrompts) => void
  resetSegmentPrompt: (index: number) => void
  savePrompts: () => void
  uploadFirstSegment: (file: File) => void
  extractTailFrame: () => void
  refreshPrompts: () => void
}

function buildEditList(
  data: JmTaskPrompts,
  drafts: Record<number, string>,
): { index: number; text: string }[] {
  const edits: { index: number; text: string }[] = []
  for (const segment of data.segments) {
    const draft = drafts[segment.index] ?? segment.prompt
    if (draft !== segment.prompt) edits.push({ index: segment.index, text: draft })
  }
  return edits
}

type ActionRunner = {
  options: PromptsOptions
  applyPrompts: (data: JmTaskPrompts) => Promise<void>
}

type PromptsActionResult = {
  task: JmTask
  prompts: JmTaskPrompts
  notice: NarrationNotice
}

async function runAction(
  runner: ActionRunner,
  key: string,
  work: (lease: AuthoringLease) => Promise<PromptsActionResult>,
): Promise<void> {
  const { options } = runner
  await runAuthoringTask({
    scope: options.authoring,
    key: `prompts:${key}`,
    exclusive: true,
    start: () => {
      options.setNotice(null)
      options.setBusy(true)
    },
    work,
    success: async (result, lease) => {
      options.setCurrentTask(result.task)
      await runner.applyPrompts(result.prompts)
      if (!options.authoring.isActive(lease)) return
      options.onPersisted?.(result.task)
      await options.reloadTasks().catch(() => undefined)
      if (!options.authoring.isActive(lease)) return
      options.setNotice(result.notice)
    },
    failure: (error) => options.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => options.setBusy(false),
  })
}

async function executeSavePrompts(
  options: PromptsOptions,
  input: {
    task: JmTask
    shootingMode: JmShootingMode
    wardrobe: string
    edits: { index: number; text: string }[]
    message: string
  },
): Promise<PromptsActionResult> {
  const { workspaceId, projectId } = options
  const data = await saveNarrationPrompts(workspaceId, projectId, input.task.id, {
    expectedVersion: input.task.version,
    shooting_mode: input.shootingMode,
    wardrobe: input.wardrobe,
    edits: input.edits,
  })
  return {
    task: data.task,
    prompts: data,
    notice: { tone: 'ok', text: `${input.message}（v${data.task.version}）` },
  }
}

async function executeUploadFirstSegment(
  options: PromptsOptions,
  task: JmTask,
  file: File,
  lease: AuthoringLease,
): Promise<PromptsActionResult> {
  const { workspaceId, projectId } = options
  const contentType = file.type.length > 0 ? file.type : 'video/mp4'
  const ticket = await createFirstSegmentUpload(workspaceId, projectId, task.id, {
    fileName: file.name,
    contentType,
    byteSize: file.size,
  })
  if (!options.authoring.isActive(lease)) throw new Error('任务已切换')
  if (!ticket.uploadGrant) throw new Error('上传凭证缺失')
  await uploadParts(file, { ...ticket, uploadGrant: ticket.uploadGrant })
  if (!options.authoring.isActive(lease)) throw new Error('任务已切换')
  const completed = await completeFirstSegmentUpload(workspaceId, projectId, task.id, {
    expectedVersion: task.version,
    uploadId: ticket.uploadId,
    sha256: await sha256OfBlob(file),
  })
  if (!options.authoring.isActive(lease)) throw new Error('任务已切换')
  const prompts = await fetchNarrationPrompts(workspaceId, projectId, completed.task.id)
  const text = completed.cache_invalidated
    ? `已更换首段视频，旧尾帧缓存已失效（v${completed.task.version}）`
    : `已绑定首段视频（v${completed.task.version}）`
  return { task: completed.task, prompts, notice: { tone: 'ok', text } }
}

async function executeExtractTailFrame(
  options: PromptsOptions,
  task: JmTask,
  lease: AuthoringLease,
): Promise<PromptsActionResult> {
  const { workspaceId, projectId } = options
  const result = await extractNarrationTailFrame(workspaceId, projectId, task.id, task.version)
  if (!options.authoring.isActive(lease)) throw new Error('任务已切换')
  const prompts = await fetchNarrationPrompts(workspaceId, projectId, result.task.id)
  return {
    task: result.task,
    prompts,
    notice: {
      tone: 'ok',
      text: result.cache_hit
        ? '已命中同尺寸 PNG 尾帧缓存'
        : `已提取同尺寸 PNG 尾帧（v${result.task.version}）`,
    },
  }
}

function usePromptsPreview(workspaceId: string, projectId: string) {
  const [previewUrl, setPreviewUrlState] = useState<string | null>(null)
  const requests = useLatestRequest()
  const setPreviewUrl = useCallback(
    (url: string | null) => {
      requests.invalidate()
      setPreviewUrlState(url)
    },
    [requests],
  )
  const syncPreview = useCallback(
    async (taskId: string, cacheReady: boolean) => {
      const ticket = requests.begin()
      if (!cacheReady) {
        if (requests.isCurrent(ticket)) setPreviewUrlState(null)
        return
      }
      const grant = await fetchTailFrameReadGrant(workspaceId, projectId, taskId).catch(() => null)
      if (requests.isCurrent(ticket)) setPreviewUrlState(grant?.url ?? null)
    },
    [projectId, requests, workspaceId],
  )
  return { previewUrl, setPreviewUrl, syncPreview }
}

function usePromptsLoader(options: PromptsOptions) {
  const { workspaceId, projectId, currentTask } = options
  const preview = usePromptsPreview(workspaceId, projectId)
  const scope = JSON.stringify([options.actor, workspaceId, projectId, options.canWrite])
  const values = usePromptValues(scope, currentTask)
  const { syncPreview, setPreviewUrl } = preview
  const { receive, resetValues } = values
  const applyPrompts = useCallback(
    async (data: JmTaskPrompts, source: 'read' | 'write' = 'write') => {
      receive(data, source)
      await syncPreview(data.task.id, data.tail_frame.cache_ready)
    },
    [receive, syncPreview],
  )
  const clear = useCallback(() => {
    resetValues()
    setPreviewUrl(null)
  }, [resetValues, setPreviewUrl])
  const request = usePromptRequest(workspaceId, projectId, currentTask, applyPrompts, clear)
  return { ...preview, ...values, applyPrompts, ...request }
}

function usePromptRequest(
  workspaceId: string,
  projectId: string,
  currentTask: JmTask | null,
  applyPrompts: (data: JmTaskPrompts, source: 'read') => Promise<void>,
  clear: () => void,
) {
  const taskId = currentTask?.id
  const taskVersion = currentTask?.version
  const [attempt, retry] = useState(0)
  const [failure, setFailure] = useState<{ id: string; version: number; message: string } | null>(null)
  const requests = useLatestRequest()
  useEffect(() => {
    setFailure(null)
    if (!taskId || taskVersion === undefined) {
      requests.invalidate()
      return clear()
    }
    const ticket = requests.begin()
    void fetchNarrationPrompts(workspaceId, projectId, taskId)
      .then((data) => {
        if (!requests.isCurrent(ticket)) return
        if (data.task.projectId !== projectId || data.task.id !== taskId || data.task.version !== taskVersion)
          throw new Error('任务版本已变化，请重新打开原任务。')
        return applyPrompts(data, 'read')
      })
      .catch((error: unknown) => {
        if (requests.isCurrent(ticket)) {
          setFailure({ id: taskId, version: taskVersion, message: errorMessageOf(error) })
        }
      })
    return () => {
      requests.invalidate()
    }
  }, [applyPrompts, clear, projectId, requests, taskId, taskVersion, workspaceId, attempt])
  return {
    promptLoadError:
      failure && failure.id === taskId && failure.version === taskVersion ? failure.message : null,
    refreshPrompts: () => retry((value) => value + 1),
  }
}

export function useNarrationPrompts(options: PromptsOptions): NarrationPromptsState {
  const { currentTask, canWrite } = options
  const state = usePromptsLoader(options)
  const {
    applyPrompts,
    applyDraftSnapshot,
    shootingMode,
    wardrobe,
    promptDrafts,
    refreshPrompts,
    promptLoadError,
  } = state
  const prompts =
    state.prompts &&
    state.prompts.task.id === currentTask?.id &&
    state.prompts.task.version === currentTask.version &&
    !promptLoadError
      ? state.prompts
      : null
  const runner: ActionRunner = { options, applyPrompts }
  const saveWithEdits = (edits: { index: number; text: string }[], message: string) => {
    if (!canWrite || !currentTask || !prompts) return
    void runAction(runner, 'save', () =>
      executeSavePrompts(options, { task: currentTask, shootingMode, wardrobe, edits, message }),
    )
  }

  return {
    prompts,
    shootingMode,
    wardrobe,
    promptDrafts,
    pendingPromptEdits: !prompts && state.dirty,
    promptLoadError,
    previewUrl: state.previewUrl,
    setShootingMode: state.setShootingMode,
    setWardrobe: state.setWardrobe,
    setPromptDraft: state.setPromptDraft,
    applyDraftSnapshot,
    resetSegmentPrompt: (index) => saveWithEdits([{ index, text: '' }], `第 ${index} 段已恢复自动提示词`),
    savePrompts: () => {
      if (prompts) saveWithEdits(buildEditList(prompts, promptDrafts), '提示词与拍摄约束已保存')
    },
    uploadFirstSegment: (file) => {
      if (canWrite && currentTask)
        void runAction(runner, 'upload', (lease) =>
          executeUploadFirstSegment(options, currentTask, file, lease),
        )
    },
    extractTailFrame: () => {
      if (canWrite && currentTask)
        void runAction(runner, 'extract-tail', (lease) =>
          executeExtractTailFrame(options, currentTask, lease),
        )
    },
    refreshPrompts,
  }
}
