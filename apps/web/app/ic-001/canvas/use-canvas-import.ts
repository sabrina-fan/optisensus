'use client'

import { useRef, useState, type ChangeEvent, type RefObject } from 'react'
import { importCanvasArchive, listCanvases } from '../../../lib/canvas-archive-client.ts'
import type {
  CanvasArchiveFile,
  CanvasFailure,
  CanvasProject,
  CanvasProjectSummary,
} from '../../../lib/canvas-archive-types.ts'
import type { ActionState, BusyState, ImportStatus } from './canvas-archive-model.ts'

type RunImportInput = {
  workspaceId: string
  file: File
  setImportStatus: (status: ImportStatus) => void
  onImported: (project: CanvasProject) => void
  onListed: (summaries: CanvasProjectSummary[]) => void
  setActionState: (state: ActionState) => void
  fileInputRef: RefObject<HTMLInputElement | null>
  setSelectedFile: (file: File | null) => void
}

function importErrorStatus(fileName: string, error: CanvasFailure): ImportStatus {
  return {
    state: 'error',
    message: `导入未完成：${error.message}`,
    fileName,
    ...(error.report === undefined ? {} : { report: error.report }),
  }
}

async function readArchiveBytes(file: File): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await file.arrayBuffer())
  } catch {
    return null
  }
}

async function runImport(input: RunImportInput): Promise<void> {
  const { workspaceId, file, setImportStatus, onImported, onListed, setActionState } = input
  const fileName = file.name
  const bytes = await readArchiveBytes(file)
  if (!bytes) {
    setImportStatus({ state: 'error', message: '读取归档文件失败', fileName })
    return
  }
  const payload: CanvasArchiveFile = { name: fileName, bytes }
  const result = await importCanvasArchive(workspaceId, payload)
  if (!result.ok) {
    setImportStatus(importErrorStatus(fileName, result.error))
    return
  }
  setImportStatus({
    state: 'success',
    message: `导入成功：${result.value.canvases.length} 个画布`,
    fileName,
    report: result.value.report,
  })
  if (input.fileInputRef.current) input.fileInputRef.current.value = ''
  input.setSelectedFile(null)
  const listed = await listCanvases(workspaceId)
  if (listed.ok) onListed(listed.value)
  const imported = result.value.canvases[0]
  if (!imported) return
  onImported(imported)
  setActionState({
    state: 'success',
    message: `已导入画布「${imported.name}」，当前版本 v${imported.version}`,
  })
}

export function useCanvasImport(options: {
  workspaceId: string
  canWrite: boolean
  busy: BusyState
  setBusy: (value: BusyState) => void
  onImported: (project: CanvasProject) => void
  onListed: (summaries: CanvasProjectSummary[]) => void
  setActionState: (state: ActionState) => void
}) {
  const { workspaceId, canWrite, busy, setBusy, onImported, onListed, setActionState } = options
  const [importStatus, setImportStatus] = useState<ImportStatus>({ state: 'idle', message: '' })
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setSelectedFile(event.target.files?.[0] ?? null)
  }

  async function importFile(load: () => Promise<File>) {
    if (!canWrite || busy !== null) return
    setBusy('import')
    try {
      const file = await load()
      setImportStatus({ state: 'loading', message: '正在导入 ' + file.name + '…', fileName: file.name })
      await runImport({
        workspaceId,
        file,
        setImportStatus,
        onImported,
        onListed,
        setActionState,
        fileInputRef,
        setSelectedFile,
      })
    } finally {
      setBusy(null)
    }
  }

  async function handleImport() {
    if (selectedFile) await importFile(() => Promise.resolve(selectedFile))
  }

  return { importStatus, selectedFile, fileInputRef, handleFileChange, handleImport, copyBundle: importFile }
}

export type CanvasImport = ReturnType<typeof useCanvasImport>
