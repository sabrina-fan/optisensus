'use client'

import { useCallback } from 'react'
import {
  createScriptArchive,
  createScriptRender,
  fetchScriptRenders,
  grantScriptDownload,
  retryScriptArchive,
  retryScriptRender,
} from '../../../../../../lib/script-video-client.ts'
import { archiveStatusLabel } from '../../../../../../lib/script-video-model.ts'
import type {
  ScriptArchive,
  ScriptDownloadGrant,
  ScriptRenderView,
} from '../../../../../../lib/script-video-types.ts'
import {
  loadArchivesFor,
  type ScriptVideoOperationOutcome,
  type ScriptVideoStateController,
} from './use-script-video-state-model.ts'

function replaceRender(renders: readonly ScriptRenderView[], next: ScriptRenderView): ScriptRenderView[] {
  const rest = renders.filter((entry) => entry.renderId !== next.renderId)
  return [next, ...rest]
}

function withArchiveId(
  renders: readonly ScriptRenderView[],
  renderId: string,
  archiveId: string,
): ScriptRenderView[] {
  return renders.map((render) => (render.renderId === renderId ? { ...render, archiveId } : render))
}

function withArchive(
  archives: Record<string, ScriptArchive>,
  renderId: string,
  archive: ScriptArchive,
): Record<string, ScriptArchive> {
  return { ...archives, [renderId]: archive }
}

function withGrant(
  grants: Record<string, ScriptDownloadGrant>,
  renderId: string,
  grant: ScriptDownloadGrant,
): Record<string, ScriptDownloadGrant> {
  return { ...grants, [renderId]: grant }
}

function isCurrentCopy(controller: ScriptVideoStateController, scope: number, copyId: string): boolean {
  return controller.isScopeCurrent(scope) && controller.read().selectedCopyId === copyId
}

function currentCopyScope(controller: ScriptVideoStateController): { scope: number; copyId: string } | null {
  const detail = controller.read().detail
  return detail ? { scope: controller.currentScope(), copyId: detail.copy.copyId } : null
}

async function reloadRendersFor(
  controller: ScriptVideoStateController,
  scope: number,
  copyId: string,
  expectedRenders: ScriptRenderView[],
): Promise<void> {
  try {
    const renders = await fetchScriptRenders(controller.base, copyId)
    if (!isCurrentCopy(controller, scope, copyId) || controller.read().renders !== expectedRenders) return
    const archives = await loadArchivesFor(controller.base, copyId, renders)
    if (!isCurrentCopy(controller, scope, copyId) || controller.read().renders !== expectedRenders) return
    controller.patch((previous) => ({
      ...previous,
      renders,
      archives: { ...previous.archives, ...archives },
    }))
  } catch {
    // 刷新失败时保留已有列表，错误由原操作提示。
  }
}

async function finishRenderOutcome(
  controller: ScriptVideoStateController,
  target: { scope: number; copyId: string },
  outcome: ScriptVideoOperationOutcome<ScriptRenderView>,
): Promise<boolean> {
  if (!outcome.current || !controller.isScopeCurrent(target.scope)) return false
  if (!isCurrentCopy(controller, target.scope, target.copyId)) return false
  if (!outcome.ok) {
    await reloadRendersFor(controller, target.scope, target.copyId, controller.read().renders)
    return false
  }
  controller.patch((previous) => ({
    ...previous,
    renders: replaceRender(previous.renders, outcome.value),
  }))
  return true
}

function archiveNoticeOf(archive: ScriptArchive): string {
  if (archive.status === 'partial_failure') {
    return `归档部分失败（已上传 ${archive.uploadedCount}/${archive.itemCount}），可重试归档。`
  }
  return `${archiveStatusLabel(archive.status)}：${archive.id}`
}

function useCreateRenderAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(async (): Promise<boolean> => {
    const target = currentCopyScope(controller)
    if (!target) return false
    const requestKey = `render-${crypto.randomUUID()}`
    const outcome = await run({
      label: 'render',
      fallback: '隔离渲染失败',
      task: async () => {
        const render = await createScriptRender(base, target.copyId, requestKey)
        return { notice: `隔离渲染完成：${render.fileName ?? render.renderId}`, value: render }
      },
    })
    return finishRenderOutcome(controller, target, outcome)
  }, [base, controller, run])
}

function useRetryRenderAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(
    async (renderId: string): Promise<boolean> => {
      const target = currentCopyScope(controller)
      if (!target) return false
      const outcome = await run({
        label: 'retry-render',
        fallback: '隔离渲染重试失败',
        task: async () => {
          const render = await retryScriptRender(base, target.copyId, renderId)
          return { notice: `第 ${render.attempt} 次渲染重试成功。`, value: render }
        },
      })
      return finishRenderOutcome(controller, target, outcome)
    },
    [base, controller, run],
  )
}

function useArchiveActions(controller: ScriptVideoStateController) {
  const { base, run } = controller
  const archiveAction = useCallback(
    async (renderId: string, retry: boolean): Promise<boolean> => {
      const detail = controller.read().detail
      if (!detail) return false
      const copyId = detail.copy.copyId
      const scope = controller.currentScope()
      const outcome = await run({
        label: retry ? 'retry-archive' : 'archive',
        fallback: retry ? '归档重试失败' : '作品归档失败',
        task: async () => {
          const archive = retry
            ? await retryScriptArchive(base, copyId, renderId)
            : await createScriptArchive(base, copyId, renderId)
          return { notice: archiveNoticeOf(archive), value: archive }
        },
      })
      if (!outcome.ok || !outcome.current) return false
      if (!isCurrentCopy(controller, scope, copyId)) return false
      const archive = outcome.value
      controller.patch((previous) => ({
        ...previous,
        archives: withArchive(previous.archives, renderId, archive),
        renders: withArchiveId(previous.renders, renderId, archive.id),
      }))
      return true
    },
    [base, controller, run],
  )
  const createArchive = useCallback((renderId: string) => archiveAction(renderId, false), [archiveAction])
  const retryArchive = useCallback((renderId: string) => archiveAction(renderId, true), [archiveAction])
  return { createArchive, retryArchive }
}

function useDownloadGrantAction(controller: ScriptVideoStateController) {
  const { base, run } = controller
  return useCallback(
    async (renderId: string): Promise<boolean> => {
      const detail = controller.read().detail
      if (!detail) return false
      const copyId = detail.copy.copyId
      const scope = controller.currentScope()
      const outcome = await run({
        label: 'download-grant',
        fallback: '下载授权申请失败',
        task: async () => {
          const value = await grantScriptDownload(base, copyId, renderId)
          return { notice: `已签发下载授权，到期 ${value.expiresAt}。`, value }
        },
      })
      if (!outcome.ok || !outcome.current) return false
      if (!isCurrentCopy(controller, scope, copyId)) return false
      controller.patch((previous) => ({
        ...previous,
        grants: withGrant(previous.grants, renderId, outcome.value),
      }))
      return true
    },
    [base, controller, run],
  )
}

export function useScriptVideoRenderActions(controller: ScriptVideoStateController) {
  const createRender = useCreateRenderAction(controller)
  const retryRender = useRetryRenderAction(controller)
  const { createArchive, retryArchive } = useArchiveActions(controller)
  const downloadGrant = useDownloadGrantAction(controller)
  return { createRender, retryRender, createArchive, retryArchive, downloadGrant }
}
