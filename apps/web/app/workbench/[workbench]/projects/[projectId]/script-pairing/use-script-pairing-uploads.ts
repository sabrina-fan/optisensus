'use client'

import { useEffect, useState } from 'react'
import {
  addScriptPairingScript,
  addScriptPairingVideo,
  ScriptPairingApiError,
  scriptPairingErrorText,
} from '../../../../../../lib/script-pairing-client.ts'
import { isScriptFileName, isVideoFileName } from '../../../../../../lib/script-pairing-labels.ts'
import type { ScriptPairingBoard } from '../../../../../../lib/script-pairing-types.ts'
import { uploadCyVideoFile } from '../../../../../../lib/script-pairing-upload.ts'
import type { PairingOperation } from './use-pairing-operation.ts'

export type UploadKind = 'video' | 'script'

type UploadFailure = {
  id: string
  kind: UploadKind
  fileName: string
  message: string
  file: File
}

export type ScriptPairingUploadsState = {
  failures: UploadFailure[]
  progress: string | null
  uploadFiles: (kind: UploadKind, files: File[]) => Promise<void>
  retryFailures: () => Promise<void>
  clearFailures: () => void
}

type UploadContext = {
  base: string
  assetsBase: string
  acceptBoard: (board: ScriptPairingBoard) => void
  message: (text: string) => void
  operation: PairingOperation
}

function failureId(fileName: string): string {
  return `${fileName}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

async function processVideoFile(context: UploadContext, file: File): Promise<ScriptPairingBoard> {
  if (!isVideoFileName(file.name)) {
    throw new ScriptPairingApiError(
      'SCRIPT_PAIRING_VIDEO_UNSUPPORTED',
      '原片仅支持 MP4、MOV、MKV、M4V 或 WEBM。',
      0,
    )
  }
  const uploaded = await uploadCyVideoFile(context.assetsBase, file)
  return addScriptPairingVideo(context.base, { ...uploaded, fileName: file.name })
}

async function processScriptFile(context: UploadContext, file: File): Promise<ScriptPairingBoard> {
  if (!isScriptFileName(file.name)) {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_SCRIPT_UNSUPPORTED', '文案仅支持 TXT 或 MD。', 0)
  }
  const content = await file.text()
  return addScriptPairingScript(context.base, { fileName: file.name, content })
}

function processFile(context: UploadContext, kind: UploadKind, file: File): Promise<ScriptPairingBoard> {
  return kind === 'video' ? processVideoFile(context, file) : processScriptFile(context, file)
}

type BatchResult = {
  succeeded: number
  failures: UploadFailure[]
  latest: ScriptPairingBoard | undefined
}

async function processBatch(
  context: UploadContext,
  entries: { kind: UploadKind; file: File }[],
  setProgress: (text: string | null) => void,
  current: () => boolean,
): Promise<BatchResult> {
  const failures: UploadFailure[] = []
  let succeeded = 0
  let latest: ScriptPairingBoard | undefined
  for (const entry of entries) {
    if (!current()) break
    setProgress(`正在处理 ${entry.file.name}…`)
    try {
      latest = await processFile(context, entry.kind, entry.file)
      if (!current()) break
      succeeded += 1
    } catch (cause) {
      if (!current()) break
      failures.push({
        id: failureId(entry.file.name),
        kind: entry.kind,
        fileName: entry.file.name,
        message: scriptPairingErrorText(cause, '文件处理失败'),
        file: entry.file,
      })
    }
  }
  if (current()) {
    setProgress(null)
    if (latest) context.acceptBoard(latest)
  }
  return { succeeded, failures, latest }
}

function batchMessage(result: BatchResult): string {
  if (result.failures.length === 0) return `已添加 ${result.succeeded} 个文件。`
  if (result.succeeded === 0) return `${result.failures.length} 个文件处理失败。`
  return `已添加 ${result.succeeded} 个文件，${result.failures.length} 个失败；失败项保留，可重试。`
}

export function useScriptPairingUploads(context: UploadContext): ScriptPairingUploadsState {
  const [failures, setFailures] = useState<UploadFailure[]>([])
  const [progress, setProgress] = useState<string | null>(null)

  useEffect(() => {
    setProgress(null)
    setFailures([])
  }, [context.base])

  const uploadFiles = async (kind: UploadKind, files: File[]): Promise<void> => {
    if (files.length === 0) return
    await context.operation.run(async (current) => {
      setFailures([])
      const result = await processBatch(
        context,
        files.map((file) => ({ kind, file })),
        setProgress,
        current,
      )
      if (!current()) return
      setFailures(result.failures)
      context.message(batchMessage(result))
    })
  }

  const retryFailures = async (): Promise<void> => {
    if (failures.length === 0) return
    const retryable = failures
    await context.operation.run(async (current) => {
      const entries = retryable.map((entry) => ({ kind: entry.kind, file: entry.file }))
      const result = await processBatch(context, entries, setProgress, current)
      if (!current()) return
      setFailures(result.failures)
      context.message(
        result.failures.length === 0
          ? `已重试成功 ${result.succeeded} 个文件。`
          : `重试成功 ${result.succeeded} 个，仍有 ${result.failures.length} 个失败。`,
      )
    })
  }

  const clearFailures = (): void => setFailures([])

  return { failures, progress, uploadFiles, retryFailures, clearFailures }
}
