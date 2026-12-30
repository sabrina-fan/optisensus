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
import {
  detailChangesOf,
  upsertCopySummary,
  type ScriptVideoStateController,
} from './use-script-video-state-model.ts'

type CreateCopyInput = { exampleId: string; name: string }

function previewNoticeOf(nodeCount: number, edgeCount: number, warnings: number): string {
  const branch = warnings > 0 ? `，有 ${warnings} 条提示` : ''
  return `已生成预览：${nodeCount} 节点 · ${edgeCount} 连线${branch}`
}

function retryInputOf(version: number, target?: ScriptTaskView): ScriptRetryInput {
  if (!target) return { version }
  return { version, kind: target.kind, itemKey: target.itemKey }
}

function applyUpdatedCopy(controller: ScriptVideoStateController, updated: ScriptCopyDetail): void {
  controller.patch((previous) => {
    const copies = upsertCopySummary(previous.copies, updated.copy)
    return previous.selectedCopyId === updated.copy.copyId
      ? { ...previous, ...detailChangesOf(updated), copies }
      : { ...previous, copies }
  })
}

function clearBoardRequest(controller: ScriptVideoStateController, scope: number, requestKey: string): void {
  if (!controller.isScopeCurrent(scope)) return
  controller.patch((previous) =>
    previous.activeBoard?.requestKey === requestKey ? { ...previous, activeBoard: null } : previous,
  )
}

function useCreateCopyAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(
    async (input: CreateCopyInput): Promise<boolean> => {
      const scope = controller.currentScope()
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
      if (!outcome.ok || !outcome.current || !controller.isScopeCurrent(scope)) return false
      const detail = outcome.value
      controller.patch((previous) => ({
        ...previous,
        ...detailChangesOf(detail),
        copies: upsertCopySummary(previous.copies, detail.copy),
        selectedCopyId: detail.copy.copyId,
        archives: {},
        grants: {},
        activeBoard: null,
      }))
      return true
    },
    [base, controller, run],
  )
}

function usePreviewAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(async (): Promise<boolean> => {
    const current = controller.read()
    const draft = current.draft
    const copyId = current.selectedCopyId
    if (!draft) return false
    const scope = controller.currentScope()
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
    if (!outcome.ok || !outcome.current || !controller.isScopeCurrent(scope)) return false
    const latest = controller.read()
    if (latest.selectedCopyId !== copyId || latest.draft !== draft) return false
    controller.patch({ previewGraph: outcome.value, previewIsDraft: true })
    return true
  }, [base, controller, run])
}

function useSaveAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(async (): Promise<boolean> => {
    const current = controller.read()
    const detail = current.detail
    const draft = current.draft
    if (!detail || !draft) return false
    const scope = controller.currentScope()
    const copyId = detail.copy.copyId
    const requestKey = `save-${crypto.randomUUID()}`
    const outcome = await run({
      label: 'save',
      fallback: '保存脚本副本失败',
      task: async ({ patch }) => {
        if (draft.settings.aiStoryboard)
          patch({ activeBoard: { requestKey, version: detail.version.version + 1, copyId } })
        const updated = await updateScriptCopy(base, copyId, patchInputOf(detail, draft, requestKey))
        return {
          notice: `已保存「${updated.version.name}」v${updated.version.version}，历史版本继续保留。`,
          value: updated,
        }
      },
    })
    clearBoardRequest(controller, scope, requestKey)
    if (!outcome.ok || !outcome.current || !controller.isScopeCurrent(scope)) return false
    applyUpdatedCopy(controller, outcome.value)
    return true
  }, [base, controller, run])
}

function useRetryTasksAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(
    async (target?: ScriptTaskView): Promise<boolean> => {
      const current = controller.read()
      const detail = current.detail
      if (!detail) return false
      const scope = controller.currentScope()
      const copyId = detail.copy.copyId
      const requestKey = 'retry-' + crypto.randomUUID()
      const board = detail.tasks.some(
        (task) =>
          task.kind === 'storyboard' &&
          task.status === 'failed' &&
          (!target || target.taskId === task.taskId),
      )
        ? { requestKey, version: detail.version.version, copyId }
        : null
      const outcome = await run({
        label: 'retry-tasks',
        fallback: '失败任务重试失败',
        task: async ({ patch }) => {
          if (board) patch({ activeBoard: board })
          if (target?.kind === 'video' && target.status === 'pending') {
            const value = await confirmScriptVideo(base, copyId, target, current.videoProfiles)
            const remaining = value.tasks.filter((task) => task.status === 'failed').length
            return {
              notice: remaining
                ? `视频任务已更新，仍有 ${remaining} 项失败。`
                : '视频任务已更新，请核对生成结果。',
              value,
            }
          }
          const updated = await retryScriptTasks(base, copyId, {
            ...retryInputOf(detail.version.version, target),
            requestKey,
          })
          const failed = updated.tasks.filter((task) => task.status === 'failed').length
          return {
            notice: updated.tasks.some((task) => task.status === 'stopped' || task.status === 'cancelled')
              ? '分镜已停止，请核对各项回执。'
              : updated.tasks.some((task) => task.kind === 'video' && task.status === 'pending')
                ? '请逐段核对视频费用并确认生成。'
                : failed === 0
                  ? '失败任务已全部重试完成。'
                  : `已重试失败任务，仍有 ${failed} 项失败。`,
            value: updated,
          }
        },
      })
      clearBoardRequest(controller, scope, requestKey)
      if (!outcome.ok || !outcome.current || !controller.isScopeCurrent(scope)) return false
      applyUpdatedCopy(controller, outcome.value)
      return true
    },
    [base, controller, run],
  )
}

export function useScriptVideoCopyActions(controller: ScriptVideoStateController) {
  const createCopy = useCreateCopyAction(controller)
  const preview = usePreviewAction(controller)
  const save = useSaveAction(controller)
  const retryFailedTasks = useRetryTasksAction(controller)
  return { createCopy, preview, save, retryFailedTasks }
}
