'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  calibrateNarrationPace,
  errorMessageOf,
  planNarrationTask,
  saveNarrationSegments,
} from '../../../../../../lib/narration-client.ts'
import { formFromTask, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmTask, NarrationNotice, NarrationSegmentInput } from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'

export type SegmentDraft = { text: string; duration: string }

export type SegmentationOptions = {
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  currentTask: JmTask | null
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  setForm: Dispatch<SetStateAction<NarrationForm>>
  setCurrentTask: (task: JmTask | null) => void
  reloadTasks: () => Promise<void>
  onPersisted?: (task: JmTask) => void
}

export type NarrationSegmentationState = {
  segmentDrafts: SegmentDraft[]
  setSegmentField: (index: number, field: keyof SegmentDraft, value: string) => void
  applyDraft: (taskId: string, drafts: readonly { text: string; duration: string }[]) => void
  plan: () => void
  calibrate: () => void
  saveSegments: () => void
}

function draftsFromTask(task: JmTask | null): SegmentDraft[] {
  if (!task) return []
  return task.segments.map((segment) => ({
    text: typeof segment.text === 'string' ? segment.text : '',
    duration: typeof segment.duration === 'number' ? String(segment.duration) : '',
  }))
}

function segmentInputsOf(drafts: readonly SegmentDraft[]): NarrationSegmentInput[] {
  return drafts.map((row) => {
    const trimmed = row.duration.trim()
    return { text: row.text, duration: trimmed.length === 0 ? 0 : Number(trimmed) }
  })
}

function paceError(error: unknown) {
  if (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number' &&
    (error.status === 0 || error.status >= 500)
  )
    return '语速测量超时或服务暂不可用，结果待核对。保留当前语速，稍后可用同一账号在本任务找回原单。'
  return errorMessageOf(error)
}

async function runAction(
  options: SegmentationOptions,
  action: (task: JmTask) => Promise<JmTask>,
  successText: string,
  describeError = errorMessageOf,
): Promise<void> {
  const task = options.currentTask
  if (!options.canWrite || !task) return
  await runAuthoringTask({
    scope: options.authoring,
    key: 'segmentation',
    exclusive: true,
    start: () => {
      options.setNotice(null)
      options.setBusy(true)
    },
    work: () => action(task),
    success: async (saved, lease) => {
      options.setCurrentTask(saved)
      options.setForm(formFromTask(saved, options.models))
      options.onPersisted?.(saved)
      await options.reloadTasks().catch(() => undefined)
      if (!options.authoring.isActive(lease)) return
      options.setNotice({ tone: 'ok', text: `${successText}（v${saved.version}）` })
    },
    failure: (error) => options.setNotice({ tone: 'error', text: describeError(error) }),
    finish: () => options.setBusy(false),
  })
}

function useSegmentationDraftState(task: JmTask | null) {
  const [segmentDrafts, setSegmentDrafts] = useState<SegmentDraft[]>(() => draftsFromTask(task))
  const draftOverrideRef = useRef<{ taskId: string; drafts: SegmentDraft[] } | null>(null)
  useEffect(() => {
    const override = draftOverrideRef.current
    draftOverrideRef.current = null
    if (override && task && override.taskId === task.id) {
      setSegmentDrafts(override.drafts)
      return
    }
    setSegmentDrafts(draftsFromTask(task))
  }, [task])

  function applyDraft(taskId: string, drafts: readonly { text: string; duration: string }[]): void {
    const next = drafts.map((row) => ({ text: row.text, duration: row.duration }))
    draftOverrideRef.current = { taskId, drafts: next }
    setSegmentDrafts(next)
  }

  function setSegmentField(index: number, field: keyof SegmentDraft, value: string): void {
    setSegmentDrafts((previous) =>
      previous.map((row, position) => (position === index ? { ...row, [field]: value } : row)),
    )
  }
  return { segmentDrafts, setSegmentField, applyDraft }
}

export function useNarrationSegmentation(options: SegmentationOptions): NarrationSegmentationState {
  const { segmentDrafts, setSegmentField, applyDraft } = useSegmentationDraftState(options.currentTask)
  return {
    segmentDrafts,
    setSegmentField,
    applyDraft,
    plan: () => {
      void runAction(
        options,
        (current) => planNarrationTask(options.workspaceId, options.projectId, current.id, current.version),
        '已按目标时长完成均衡分段',
      )
    },
    calibrate: () => {
      void runAction(
        options,
        (current) =>
          calibrateNarrationPace(options.workspaceId, options.projectId, current.id, current.version),
        '参考语速已校准并应用',
        paceError,
      )
    },
    saveSegments: () => {
      void runAction(
        options,
        (current) =>
          saveNarrationSegments(
            options.workspaceId,
            options.projectId,
            current.id,
            current.version,
            segmentInputsOf(segmentDrafts),
          ),
        '分段已保存',
      )
    },
  }
}
