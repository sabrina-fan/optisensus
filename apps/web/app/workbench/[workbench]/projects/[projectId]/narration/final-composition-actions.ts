import { downloadFinalComposition } from '../../../../../../lib/jm-downloads.ts'
import type { Dispatch, SetStateAction } from 'react'
import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import {
  composeFinalVersion,
  finalErrorInfo,
  issueFinalCompositionReadGrant,
} from '../../../../../../lib/jm-final-client.ts'
import type { JmFinalCompositionsState } from '../../../../../../lib/jm-final-types.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'

export type FinalCompositionNotice = {
  tone: 'ok' | 'error'
  text: string
  hint?: string
}

export type FinalCompositionPreview = {
  compositionId: string
  versionId: string
  url: string
}

export type Authorization = 'preserve' | 'official' | null

export type FinalCompositionRuntime = {
  workspaceId: string
  projectId: string
  taskId: string
  taskVersion: number
  scope: AuthoringScope
  canWrite: boolean
  busy: boolean
  data: JmFinalCompositionsState | null
  action: string | null
  onChanged: () => void
  setData: Dispatch<SetStateAction<JmFinalCompositionsState | null>>
  setAction: (value: string | null) => void
  setNotice: (notice: FinalCompositionNotice | null) => void
  setPreview: Dispatch<SetStateAction<FinalCompositionPreview | null>>
  authorization: Authorization
  setAuthorization: (value: Authorization) => void
}

function composeBlocked(runtime: FinalCompositionRuntime): boolean {
  return !runtime.canWrite || runtime.busy || runtime.action !== null || runtime.scope.busy
}

function composeFailureNotice(error: unknown): FinalCompositionNotice {
  const info = finalErrorInfo(error)
  const prefix =
    info.code === 'JM_TASK_CONFLICT'
      ? '合成前任务或片段已变化，请刷新后重试。'
      : '失败不会替换当前成片，原有成片与历史版本均已保留。'
  return {
    tone: 'error',
    text: `成片合成失败：${info.message}`,
    hint: prefix,
  }
}

export async function runComposeAction(runtime: FinalCompositionRuntime): Promise<void> {
  if (composeBlocked(runtime) || !runtime.authorization) return
  const data = runtime.data
  if (!data || !data.ready) {
    runtime.setNotice({
      tone: 'error',
      text: '当前分段尚未全部通过复核或人工确认，不能合成成片。',
    })
    return
  }
  await runAuthoringTask({
    scope: runtime.scope,
    key: 'final-compose',
    exclusive: true,
    start: () => {
      runtime.setAction('compose')
      runtime.setNotice(null)
    },
    work: () =>
      composeFinalVersion(runtime.workspaceId, runtime.projectId, runtime.taskId, {
        expectedVersion: runtime.taskVersion,
        ...(runtime.authorization === 'preserve'
          ? {
              licenseAuthorized: false as const,
              materialAuthorized: true as const,
              watermarkMode: 'preserve' as const,
            }
          : { licenseAuthorized: true as const }),
        watermarkErase: false,
      }),
    success: (result) => {
      runtime.setData(result.state)
      runtime.setAuthorization(null)
      runtime.setNotice({
        tone: 'ok',
        text: `已生成成片 v${result.composition.versionNumber}（${result.composition.output.durationSeconds.toFixed(1)} 秒），已写入项目资产并完成归档。`,
      })
      runtime.onChanged()
    },
    failure: (cause) => runtime.setNotice(composeFailureNotice(cause)),
    finish: () => runtime.setAction(null),
  })
}

export async function runPreviewAction(
  runtime: FinalCompositionRuntime,
  compositionId: string,
): Promise<void> {
  if (runtime.action !== null || runtime.scope.busy) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `final-preview-${compositionId}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`preview-${compositionId}`)
      runtime.setNotice(null)
    },
    work: () =>
      issueFinalCompositionReadGrant(
        runtime.workspaceId,
        runtime.projectId,
        runtime.taskId,
        compositionId,
        'preview',
      ),
    success: (grant) => runtime.setPreview({ compositionId, versionId: grant.versionId, url: grant.url }),
    failure: (cause) =>
      runtime.setNotice({
        tone: 'error',
        text: `成片预览授权失败：${finalErrorInfo(cause).message}`,
      }),
    finish: () => runtime.setAction(null),
  })
}

export async function runDownloadAction(
  runtime: FinalCompositionRuntime,
  compositionId: string,
  fileName: string,
): Promise<void> {
  if (runtime.action !== null || runtime.scope.busy) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `final-download-${compositionId}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`download-${compositionId}`)
      runtime.setNotice(null)
    },
    work: (lease) => {
      const state = runtime.data
      const selected = state?.compositions.find((item) => item.compositionId === compositionId)
      if (state?.taskId !== runtime.taskId || !selected || selected.output.fileName !== fileName)
        throw new Error('成片版本已变化，请重新选择')
      return downloadFinalComposition(
        { ...runtime, isCurrent: () => runtime.scope.isActive(lease) },
        compositionId,
        selected.output,
      )
    },
    success: (blob) => {
      const blobUrl = URL.createObjectURL(blob)
      triggerBrowserDownload(blobUrl, fileName)
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
      runtime.setNotice({ tone: 'ok', text: `已开始下载成片 ${fileName}。` })
    },
    failure: (cause) =>
      runtime.setNotice({
        tone: 'error',
        text: `成片下载失败：${finalErrorInfo(cause).message}`,
      }),
    finish: () => runtime.setAction(null),
  })
}
