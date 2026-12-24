'use client'

import { useState } from 'react'
import { exportCanvasArchive, triggerBlobDownload } from '../../../lib/canvas-archive-client.ts'
import type { CanvasFailure, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { BusyState, ExportStatus } from './canvas-archive-model.ts'

function exportErrorDetail(failure: CanvasFailure): string {
  const detail = failure.issues
    ?.map((issue) => `${issue.path ?? issue.storageKey ?? '媒体'}：${issue.code}`)
    .join('；')
  if (!detail) return failure.message
  return `${failure.message}（${detail}）`
}

function exportSuccessMessage(fileName: string, version: string | undefined): string {
  return `已导出 ${fileName}${version ? ` · 版本 v${version}` : ''}`
}

async function runExport(input: {
  workspaceId: string
  canvasId: string
  setExportStatus: (status: ExportStatus) => void
}): Promise<void> {
  const result = await exportCanvasArchive(input.workspaceId, input.canvasId)
  if (!result.ok) {
    input.setExportStatus({ state: 'error', message: exportErrorDetail(result.error) })
    return
  }
  triggerBlobDownload(result.value.blob, result.value.fileName)
  input.setExportStatus({
    state: 'success',
    message: exportSuccessMessage(result.value.fileName, result.value.version),
  })
}

export function useCanvasExport(options: {
  workspaceId: string
  canvas: CanvasProject | null
  busy: BusyState
  setBusy: (value: BusyState) => void
}) {
  const { workspaceId, canvas, busy, setBusy } = options
  const [exportStatus, setExportStatus] = useState<ExportStatus>({ state: 'idle', message: '' })

  async function handleExport() {
    if (!canvas || busy !== null) return
    setBusy('export')
    setExportStatus({ state: 'loading', message: '正在导出画布归档…' })
    try {
      await runExport({ workspaceId, canvasId: canvas.id, setExportStatus })
    } finally {
      setBusy(null)
    }
  }

  return { exportStatus, handleExport }
}

export type CanvasExport = ReturnType<typeof useCanvasExport>
