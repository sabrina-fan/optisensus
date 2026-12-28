'use client'

import { useCallback } from 'react'
import {
  createScriptCopy,
  previewScript,
  retryScriptTasks,
  confirmScriptVideo,
  updateScriptCopy,
  type ScriptRetryInput,
} from '../../../../../../lib/script-video-client.ts'
import {
  createInputOfExample,
  patchInputOf,
  previewInputOf,
} from '../../../../../../lib/script-video-model.ts'
import type { ScriptCopyDetail, ScriptTaskView } from '../../../../../../lib/script-video-types.ts'
import { useScriptVideoRunner } from './use-script-video-runner.ts'
import {
  detailChangesOf,
  upsertCopySummary,
  type ScriptVideoPatch,
  type ScriptVideoStateController,
} from './use-script-video-state.ts'

type CreateCopyInput = { exampleId: string; name: string }

export type CopyActions = {
  createCopy: (input: CreateCopyInput) => Promise<boolean>
  preview: () => Promise<boolean>
  save: () => Promise<boolean>
  retryFailedTasks: (target?: ScriptTaskView) => Promise<boolean>
}

function previewNoticeOf(nodeCount: number, edgeCount: number, warnings: number): string {
  const branch = warnings > 0 ? `，有 ${warnings} 条提示` : ''
  return `已生成预览：${nodeCount} 节点 · ${edgeCount} 连线${branch}`
}

function retryInputOf(version: number, target?: ScriptTaskView): ScriptRetryInput {
  if (!target) return { version }
  return { version, kind: target.kind, itemKey: target.itemKey }
}

function applyUpdatedCopy(patch: ScriptVideoPatch, updated: ScriptCopyDetail): void {
  patch((previous) => ({
    ...previous,
    ...detailChangesOf(updated),
    copies: upsertCopySummary(previous.copies, updated.copy),
  }))
}

function useCreateCopyAction(controller: ScriptVideoStateController): CopyActions['createCopy'] {
  const { patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(
    async (input: CreateCopyInput): Promise<boolean> => {
      const requestKey = `copy-${crypto.randomUUID()}`
      const outcome = await run({
        label: 'create-copy',
        fallback: '另存个人副本失败',
        task: async () => {
          const detail = await createScriptCopy(
            base,
            createInputOfExample({ requestKey, name: input.name, exampleId: input.exampleId }),
          )
          return {
            notice: `已生成个人副本「${detail.copy.name}」v${detail.copy.latestVersion}，示例保持只读不变。`,
            value: detail,
          }
        },
      })
      if (!outcome.ok) return false
      const detail = outcome.value
      patch((previous) => ({
        ...previous,
        ...detailChangesOf(detail),
        copies: upsertCopySummary(previous.copies, detail.copy),
        selectedCopyId: detail.copy.copyId,
        archives: {},
        grants: {},
      }))
      return true
    },
    [base, patch, run],
  )
}

function usePreviewAction(controller: ScriptVideoStateController): CopyActions['preview'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(async (): Promise<boolean> => {
    const draft = state.draft
    if (!draft) return false
    const outcome = await run({
      label: 'preview',
      fallback: '脚本预览失败',
      task: async () => {
        const result = await previewScript(base, previewInputOf(draft))
        return {
          notice: previewNoticeOf(
            result.preview.nodeCount,
            result.preview.edgeCount,
            result.preview.warnings.length,
          ),
          value: result.preview,
        }
      },
    })
    if (!outcome.ok) return false
    patch({ previewGraph: outcome.value, previewIsDraft: true })
    return true
  }, [base, patch, run, state.draft])
}

function useSaveAction(controller: ScriptVideoStateController): CopyActions['save'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(async (): Promise<boolean> => {
    const detail = state.detail
    const draft = state.draft
    if (!detail || !draft) return false
    const requestKey = `save-${crypto.randomUUID()}`
    if (draft.settings.aiStoryboard)
      patch({ activeBoard: { requestKey, version: detail.version.version + 1, copyId: detail.copy.copyId } })
    const outcome = await run({
      label: 'save',
      fallback: '保存脚本副本失败',
      task: async () => {
        const updated = await updateScriptCopy(
          base,
          detail.copy.copyId,
          patchInputOf(detail, draft, requestKey),
        )
        return {
          notice: `已保存「${updated.version.name}」v${updated.version.version}，历史版本继续保留。`,
          value: updated,
        }
      },
    })
    patch({ activeBoard: null })
    if (!outcome.ok) return false
    applyUpdatedCopy(patch, outcome.value)
    return true
  }, [base, patch, run, state.detail, state.draft])
}

function useRetryTasksAction(controller: ScriptVideoStateController): CopyActions['retryFailedTasks'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(
    async (target?: ScriptTaskView): Promise<boolean> => {
      const detail = state.detail
      if (!detail) return false
      const requestKey = 'retry-' + crypto.randomUUID()
      if (
        detail.tasks.some(
          (task) =>
            task.kind === 'storyboard' &&
            task.status === 'failed' &&
            (!target || target.taskId === task.taskId),
        )
      )
        patch({ activeBoard: { requestKey, version: detail.version.version, copyId: detail.copy.copyId } })
      const outcome = await run({
        label: 'retry-tasks',
        fallback: '失败任务重试失败',
        task: async () => {
          if (target?.kind === 'video' && target.status === 'pending') {
            const value = await confirmScriptVideo(base, detail.copy.copyId, target)
            const remaining = value.tasks.filter((t) => t.status === 'failed').length
            return {
              notice: remaining
                ? `视频任务已更新，仍有 ${remaining} 项失败。`
                : '视频任务已更新，请核对生成结果。',
              value,
            }
          }
          const updated = await retryScriptTasks(base, detail.copy.copyId, {
            ...retryInputOf(detail.version.version, target),
            requestKey,
          })
          const failed = updated.tasks.filter((task) => task.status === 'failed').length
          return {
            notice: updated.tasks.some((task) => task.status === 'stopped' || task.status === 'cancelled')
              ? '分镜已停止，请核对各项回执。'
              : updated.tasks.some((t) => t.kind === 'video' && t.status === 'pending')
                ? '请逐段核对视频费用并确认生成。'
                : failed === 0
                  ? '失败任务已全部重试完成。'
                  : `已重试失败任务，仍有 ${failed} 项失败。`,
            value: updated,
          }
        },
      })
      patch({ activeBoard: null })
      if (!outcome.ok) return false
      applyUpdatedCopy(patch, outcome.value)
      return true
    },
    [base, patch, run, state.detail],
  )
}

export function useScriptVideoCopyActions(controller: ScriptVideoStateController): CopyActions {
  const createCopy = useCreateCopyAction(controller)
  const preview = usePreviewAction(controller)
  const save = useSaveAction(controller)
  const retryFailedTasks = useRetryTasksAction(controller)
  return { createCopy, preview, save, retryFailedTasks }
}
