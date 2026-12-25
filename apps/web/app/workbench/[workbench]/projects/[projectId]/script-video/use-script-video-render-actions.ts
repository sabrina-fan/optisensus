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
import { useScriptVideoRunner, type OperationOutcome } from './use-script-video-runner.ts'
import {
  loadArchivesFor,
  type ScriptVideoPatch,
  type ScriptVideoStateController,
} from './use-script-video-state.ts'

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

async function reloadRendersFor(base: string, copyId: string, patch: ScriptVideoPatch): Promise<void> {
  try {
    const renders = await fetchScriptRenders(base, copyId)
    const archives = await loadArchivesFor(base, copyId, renders)
    patch((previous) => ({ ...previous, renders, archives: { ...previous.archives, ...archives } }))
  } catch {
    // 刷新失败时保留已有列表，错误由原操作提示。
  }
}

function archiveNoticeOf(archive: ScriptArchive): string {
  if (archive.status === 'partial_failure') {
    return `归档部分失败（已上传 ${archive.uploadedCount}/${archive.itemCount}），可重试归档。`
  }
  return `${archiveStatusLabel(archive.status)}：${archive.id}`
}

export type RenderActions = {
  createRender: () => Promise<boolean>
  retryRender: (renderId: string) => Promise<boolean>
  createArchive: (renderId: string) => Promise<boolean>
  retryArchive: (renderId: string) => Promise<boolean>
  downloadGrant: (renderId: string) => Promise<boolean>
}

async function settleRenderOutcome(input: {
  base: string
  patch: ScriptVideoPatch
  copyId: string
  outcome: OperationOutcome<ScriptRenderView>
}): Promise<boolean> {
  const { base, patch, copyId, outcome } = input
  if (!outcome.ok) {
    await reloadRendersFor(base, copyId, patch)
    return false
  }
  const next = outcome.value
  patch((previous) => ({ ...previous, renders: replaceRender(previous.renders, next) }))
  return true
}

function useCreateRenderAction(controller: ScriptVideoStateController): RenderActions['createRender'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(async (): Promise<boolean> => {
    const detail = state.detail
    if (!detail) return false
    const copyId = detail.copy.copyId
    const requestKey = `render-${crypto.randomUUID()}`
    const outcome = await run({
      label: 'render',
      fallback: '隔离渲染失败',
      task: async () => {
        const render = await createScriptRender(base, copyId, requestKey)
        return { notice: `隔离渲染完成：${render.fileName ?? render.renderId}`, value: render }
      },
    })
    return settleRenderOutcome({ base, patch, copyId, outcome })
  }, [base, patch, run, state.detail])
}

function useRetryRenderAction(controller: ScriptVideoStateController): RenderActions['retryRender'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  return useCallback(
    async (renderId: string): Promise<boolean> => {
      const detail = state.detail
      if (!detail) return false
      const copyId = detail.copy.copyId
      const outcome = await run({
        label: 'retry-render',
        fallback: '隔离渲染重试失败',
        task: async () => {
          const render = await retryScriptRender(base, copyId, renderId)
          return { notice: `第 ${render.attempt} 次渲染重试成功。`, value: render }
        },
      })
      return settleRenderOutcome({ base, patch, copyId, outcome })
    },
    [base, patch, run, state.detail],
  )
}

function useArchiveActions(
  controller: ScriptVideoStateController,
): Pick<RenderActions, 'createArchive' | 'retryArchive'> {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  const archiveAction = useCallback(
    async (renderId: string, retry: boolean): Promise<boolean> => {
      const detail = state.detail
      if (!detail) return false
      const copyId = detail.copy.copyId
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
      if (!outcome.ok) return false
      const archive = outcome.value
      patch((previous) => ({
        ...previous,
        archives: withArchive(previous.archives, renderId, archive),
        renders: withArchiveId(previous.renders, renderId, archive.id),
      }))
      return true
    },
    [base, patch, run, state.detail],
  )
  const createArchive = useCallback((renderId: string) => archiveAction(renderId, false), [archiveAction])
  const retryArchive = useCallback((renderId: string) => archiveAction(renderId, true), [archiveAction])
  return { createArchive, retryArchive }
}

function useDownloadGrantAction(controller: ScriptVideoStateController): RenderActions['downloadGrant'] {
  const { state, patch, base } = controller
  const run = useScriptVideoRunner(patch)
  const copyId = state.detail?.copy.copyId ?? null
  const download = useCallback(
    async (renderId: string): Promise<boolean> => {
      if (copyId === null) return false
      const outcome = await run({
        label: 'download-grant',
        fallback: '下载授权申请失败',
        task: async () => {
          const value = await grantScriptDownload(base, copyId, renderId)
          return { notice: `已签发下载授权，到期 ${value.expiresAt}。`, value }
        },
      })
      if (!outcome.ok) return false
      const grant = outcome.value
      patch((previous) => ({ ...previous, grants: withGrant(previous.grants, renderId, grant) }))
      return true
    },
    [base, copyId, patch, run],
  )
  return download
}

export function useScriptVideoRenderActions(controller: ScriptVideoStateController): RenderActions {
  const createRender = useCreateRenderAction(controller)
  const retryRender = useRetryRenderAction(controller)
  const { createArchive, retryArchive } = useArchiveActions(controller)
  const downloadGrant = useDownloadGrantAction(controller)
  return { createRender, retryRender, createArchive, retryArchive, downloadGrant }
}
