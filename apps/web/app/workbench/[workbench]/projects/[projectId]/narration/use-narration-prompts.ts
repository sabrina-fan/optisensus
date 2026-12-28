'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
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

export type PromptsOptions = {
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

function draftsFromPrompts(data: JmTaskPrompts | null): Record<number, string> {
  if (!data) return {}
  const next: Record<number, string> = {}
  for (const segment of data.segments) next[segment.index] = segment.prompt
  return next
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

async function runAction(options: PromptsOptions, work: () => Promise<NarrationNotice>): Promise<void> {
  options.setNotice(null)
  options.setBusy(true)
  try {
    options.setNotice(await work())
  } catch (error: unknown) {
    options.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    options.setBusy(false)
  }
}

async function executeSavePrompts(
  runner: ActionRunner,
  input: {
    task: JmTask
    shootingMode: JmShootingMode
    wardrobe: string
    edits: { index: number; text: string }[]
    message: string
  },
): Promise<NarrationNotice> {
  const { workspaceId, projectId, setCurrentTask, reloadTasks } = runner.options
  const data = await saveNarrationPrompts(workspaceId, projectId, input.task.id, {
    expectedVersion: input.task.version,
    shooting_mode: input.shootingMode,
    wardrobe: input.wardrobe,
    edits: input.edits,
  })
  setCurrentTask(data.task)
  await runner.applyPrompts(data)
  runner.options.onPersisted?.(data.task)
  await reloadTasks().catch(() => undefined)
  return { tone: 'ok', text: `${input.message}（v${data.task.version}）` }
}

async function executeUploadFirstSegment(
  runner: ActionRunner,
  task: JmTask,
  file: File,
): Promise<NarrationNotice> {
  const { workspaceId, projectId, setCurrentTask, reloadTasks } = runner.options
  const contentType = file.type.length > 0 ? file.type : 'video/mp4'
  const ticket = await createFirstSegmentUpload(workspaceId, projectId, task.id, {
    fileName: file.name,
    contentType,
    byteSize: file.size,
  })
  if (!ticket.uploadGrant) throw new Error('上传凭证缺失')
  await uploadParts(file, { ...ticket, uploadGrant: ticket.uploadGrant })
  const completed = await completeFirstSegmentUpload(workspaceId, projectId, task.id, {
    expectedVersion: task.version,
    uploadId: ticket.uploadId,
    sha256: await sha256OfBlob(file),
  })
  setCurrentTask(completed.task)
  await reloadTasks().catch(() => undefined)
  await runner.applyPrompts(await fetchNarrationPrompts(workspaceId, projectId, completed.task.id))
  runner.options.onPersisted?.(completed.task)
  const text = completed.cache_invalidated
    ? `已更换首段视频，旧尾帧缓存已失效（v${completed.task.version}）`
    : `已绑定首段视频（v${completed.task.version}）`
  return { tone: 'ok', text }
}

async function executeExtractTailFrame(runner: ActionRunner, task: JmTask): Promise<NarrationNotice> {
  const { workspaceId, projectId, setCurrentTask, reloadTasks } = runner.options
  const result = await extractNarrationTailFrame(workspaceId, projectId, task.id, task.version)
  setCurrentTask(result.task)
  await reloadTasks().catch(() => undefined)
  await runner.applyPrompts(await fetchNarrationPrompts(workspaceId, projectId, result.task.id))
  runner.options.onPersisted?.(result.task)
  return {
    tone: 'ok',
    text: result.cache_hit ? '已命中同尺寸 PNG 尾帧缓存' : `已提取同尺寸 PNG 尾帧（v${result.task.version}）`,
  }
}

function usePromptsPreview(workspaceId: string, projectId: string) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const syncPreview = useCallback(
    async (taskId: string, cacheReady: boolean) => {
      if (!cacheReady) return setPreviewUrl(null)
      const grant = await fetchTailFrameReadGrant(workspaceId, projectId, taskId).catch(() => null)
      setPreviewUrl(grant?.url ?? null)
    },
    [projectId, workspaceId],
  )
  return { previewUrl, setPreviewUrl, syncPreview }
}

function usePromptValues() {
  const [prompts, setPrompts] = useState<JmTaskPrompts | null>(null)
  const [shootingMode, setShootingMode] = useState<JmShootingMode>('tripod')
  const [wardrobe, setWardrobe] = useState('')
  const [promptDrafts, setPromptDrafts] = useState<Record<number, string>>({})
  const applyDraftValues = useCallback((override: NarrationDraftPrompts) => {
    setShootingMode(override.shootingMode)
    setWardrobe(override.wardrobe)
    setPromptDrafts({ ...override.promptDrafts })
  }, [])
  const resetValues = useCallback(() => {
    setPrompts(null)
    setShootingMode('tripod')
    setWardrobe('')
    setPromptDrafts({})
  }, [])
  return {
    prompts,
    setPrompts,
    shootingMode,
    setShootingMode,
    wardrobe,
    setWardrobe,
    promptDrafts,
    setPromptDrafts,
    applyDraftValues,
    resetValues,
  }
}

function usePromptsLoader(workspaceId: string, projectId: string, currentTask: JmTask | null) {
  const preview = usePromptsPreview(workspaceId, projectId)
  const values = usePromptValues()
  const draftOverrideRef = useRef<{ taskId: string; prompts: NarrationDraftPrompts } | null>(null)
  const loadedRef = useRef<{ taskId: string; version: number } | null>(null)
  const { setPrompts, setShootingMode, setWardrobe, setPromptDrafts } = values
  const { syncPreview, setPreviewUrl } = preview
  const { applyDraftValues, resetValues } = values
  const applyPrompts = useCallback(
    async (data: JmTaskPrompts) => {
      loadedRef.current = { taskId: data.task.id, version: data.task.version }
      setPrompts(data)
      const override = draftOverrideRef.current
      if (override && override.taskId === data.task.id) {
        draftOverrideRef.current = null
        applyDraftValues(override.prompts)
      } else {
        setShootingMode(data.shooting_mode)
        setWardrobe(data.wardrobe)
        setPromptDrafts(draftsFromPrompts(data))
      }
      await syncPreview(data.task.id, data.tail_frame.cache_ready)
    },
    [applyDraftValues, setPrompts, setPromptDrafts, setShootingMode, setWardrobe, syncPreview],
  )
  const applyDraftSnapshot = useCallback(
    (taskId: string, taskVersion: number, promptsValue: NarrationDraftPrompts) => {
      applyDraftValues(promptsValue)
      const loaded = loadedRef.current
      if (loaded && loaded.taskId === taskId && loaded.version === taskVersion) return
      draftOverrideRef.current = { taskId, prompts: promptsValue }
    },
    [applyDraftValues],
  )
  const clear = useCallback(() => {
    draftOverrideRef.current = null
    loadedRef.current = null
    resetValues()
    setPreviewUrl(null)
  }, [resetValues, setPreviewUrl])
  const request = usePromptRequest(workspaceId, projectId, currentTask, applyPrompts, clear)
  return { ...preview, ...values, applyPrompts, applyDraftSnapshot, ...request }
}

function usePromptRequest(
  workspaceId: string,
  projectId: string,
  currentTask: JmTask | null,
  applyPrompts: ActionRunner['applyPrompts'],
  clear: () => void,
) {
  const taskId = currentTask?.id
  const taskVersion = currentTask?.version
  const [attempt, retry] = useState(0)
  const [failure, setFailure] = useState<{ id: string; version: number; message: string } | null>(null)
  useEffect(() => {
    setFailure(null)
    if (!taskId || taskVersion === undefined) return clear()
    let cancelled = false
    void fetchNarrationPrompts(workspaceId, projectId, taskId)
      .then((data) => {
        if (cancelled) return
        if (data.task.id !== taskId || data.task.version !== taskVersion)
          throw new Error('任务版本已变化，请重新打开原任务。')
        return applyPrompts(data)
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure({ id: taskId, version: taskVersion, message: errorMessageOf(error) })
      })
    return () => {
      cancelled = true
    }
  }, [applyPrompts, clear, projectId, taskId, taskVersion, workspaceId, attempt])
  return {
    promptLoadError:
      failure && failure.id === taskId && failure.version === taskVersion ? failure.message : null,
    refreshPrompts: () => retry((value) => value + 1),
  }
}

export function useNarrationPrompts(options: PromptsOptions): NarrationPromptsState {
  const { workspaceId, projectId, currentTask, canWrite } = options
  const state = usePromptsLoader(workspaceId, projectId, currentTask)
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
    void runAction(options, () =>
      executeSavePrompts(runner, { task: currentTask, shootingMode, wardrobe, edits, message }),
    )
  }

  return {
    prompts,
    shootingMode,
    wardrobe,
    promptDrafts,
    promptLoadError,
    previewUrl: state.previewUrl,
    setShootingMode: state.setShootingMode,
    setWardrobe: state.setWardrobe,
    setPromptDraft: (index, value) => state.setPromptDrafts((prev) => ({ ...prev, [index]: value })),
    applyDraftSnapshot,
    resetSegmentPrompt: (index) => saveWithEdits([{ index, text: '' }], `第 ${index} 段已恢复自动提示词`),
    savePrompts: () => {
      if (prompts) saveWithEdits(buildEditList(prompts, promptDrafts), '提示词与拍摄约束已保存')
    },
    uploadFirstSegment: (file) => {
      if (canWrite && currentTask)
        void runAction(options, () => executeUploadFirstSegment(runner, currentTask, file))
    },
    extractTailFrame: () => {
      if (canWrite && currentTask) void runAction(options, () => executeExtractTailFrame(runner, currentTask))
    },
    refreshPrompts,
  }
}
