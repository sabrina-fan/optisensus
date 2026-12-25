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
}

export type NarrationPromptsState = {
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  previewUrl: string | null
  setShootingMode: (mode: JmShootingMode) => void
  setWardrobe: (value: string) => void
  setPromptDraft: (index: number, value: string) => void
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

async function sha256HexOf(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

async function uploadParts(
  fileBytes: Uint8Array,
  ticket: {
    partSizeBytes: number
    partCount: number
    uploadGrant: { url: string; method: string }
    contentType: string
  },
): Promise<void> {
  const separator = ticket.uploadGrant.url.includes('?') ? '&' : '?'
  for (let index = 0; index < ticket.partCount; index += 1) {
    const start = index * ticket.partSizeBytes
    const chunk = fileBytes.subarray(start, start + ticket.partSizeBytes)
    const response = await fetch(`${ticket.uploadGrant.url}${separator}partNumber=${index + 1}`, {
      method: ticket.uploadGrant.method,
      headers: { 'Content-Type': ticket.contentType },
      body: chunk as unknown as BodyInit,
    })
    if (!response.ok) throw new Error(`首段视频分片 ${index + 1} 上传失败`)
  }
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
  await reloadTasks().catch(() => undefined)
  return { tone: 'ok', text: `${input.message}（v${data.task.version}）` }
}

async function executeUploadFirstSegment(
  runner: ActionRunner,
  task: JmTask,
  file: File,
): Promise<NarrationNotice> {
  const { workspaceId, projectId, setCurrentTask, reloadTasks } = runner.options
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = file.type.length > 0 ? file.type : 'video/mp4'
  const ticket = await createFirstSegmentUpload(workspaceId, projectId, task.id, {
    fileName: file.name,
    contentType,
    byteSize: bytes.byteLength,
  })
  if (!ticket.uploadGrant) throw new Error('上传凭证缺失')
  await uploadParts(bytes, { ...ticket, uploadGrant: ticket.uploadGrant })
  const completed = await completeFirstSegmentUpload(workspaceId, projectId, task.id, {
    expectedVersion: task.version,
    uploadId: ticket.uploadId,
    sha256: await sha256HexOf(bytes),
  })
  setCurrentTask(completed.task)
  await reloadTasks().catch(() => undefined)
  await runner.applyPrompts(await fetchNarrationPrompts(workspaceId, projectId, completed.task.id))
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
  return {
    tone: 'ok',
    text: result.cache_hit ? '已命中同尺寸 PNG 尾帧缓存' : `已提取同尺寸 PNG 尾帧（v${result.task.version}）`,
  }
}

function usePromptsLoader(workspaceId: string, projectId: string, currentTask: JmTask | null) {
  const [prompts, setPrompts] = useState<JmTaskPrompts | null>(null)
  const [shootingMode, setShootingMode] = useState<JmShootingMode>('tripod')
  const [wardrobe, setWardrobe] = useState('')
  const [promptDrafts, setPromptDrafts] = useState<Record<number, string>>({})
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  const syncPreview = useCallback(
    async (taskId: string, cacheReady: boolean) => {
      if (!cacheReady) return setPreviewUrl(null)
      const grant = await fetchTailFrameReadGrant(workspaceId, projectId, taskId).catch(() => null)
      setPreviewUrl(grant?.url ?? null)
    },
    [projectId, workspaceId],
  )
  const applyPrompts = useCallback(
    async (data: JmTaskPrompts) => {
      setPrompts(data)
      setShootingMode(data.shooting_mode)
      setWardrobe(data.wardrobe)
      setPromptDrafts(draftsFromPrompts(data))
      await syncPreview(data.task.id, data.tail_frame.cache_ready)
    },
    [syncPreview],
  )
  const clear = useCallback(() => {
    setPrompts(null)
    setShootingMode('tripod')
    setWardrobe('')
    setPromptDrafts({})
    setPreviewUrl(null)
  }, [])
  const taskId = currentTask?.id ?? null
  const taskVersion = currentTask?.version ?? 0
  useEffect(() => {
    if (!taskId) return clear()
    let cancelled = false
    void fetchNarrationPrompts(workspaceId, projectId, taskId)
      .then((data) => (cancelled ? undefined : applyPrompts(data)))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [applyPrompts, clear, projectId, taskId, taskVersion, workspaceId])

  return {
    prompts,
    shootingMode,
    wardrobe,
    promptDrafts,
    previewUrl,
    setShootingMode,
    setWardrobe,
    setPromptDrafts,
    applyPrompts,
    clear,
  }
}

export function useNarrationPrompts(options: PromptsOptions): NarrationPromptsState {
  const { workspaceId, projectId, currentTask, canWrite } = options
  const state = usePromptsLoader(workspaceId, projectId, currentTask)
  const { applyPrompts, prompts, shootingMode, wardrobe, promptDrafts, clear } = state
  const taskId = currentTask?.id ?? null
  const refreshPrompts = useCallback(() => {
    if (!taskId) return clear()
    void fetchNarrationPrompts(workspaceId, projectId, taskId)
      .then((data) => applyPrompts(data))
      .catch(() => undefined)
  }, [applyPrompts, clear, projectId, taskId, workspaceId])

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
    previewUrl: state.previewUrl,
    setShootingMode: state.setShootingMode,
    setWardrobe: state.setWardrobe,
    setPromptDraft: (index, value) => state.setPromptDrafts((prev) => ({ ...prev, [index]: value })),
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
