import { useLayoutEffect, useRef, useState } from 'react'
import { UploadPartError } from '../../../../../../lib/upload-grant.ts'
import {
  transcriptionErrorMessage,
  uploadBenchmarkFile,
} from '../../../../../../lib/jm-transcription-client.ts'
import type { JmBenchmark } from '../../../../../../lib/jm-transcription-types.ts'

type LeafUploadProgress = { completed: number; total: number }

export type TranscriptionUploadState = {
  uploading: boolean
  progress: LeafUploadProgress | null
  error: string | null
  fileName: string | null
  upload: (file: File) => void
}

function failureMessage(cause: unknown) {
  const message = transcriptionErrorMessage(cause)
  return cause instanceof UploadPartError && cause.retryable
    ? message + '。请在本标签页重新选择同一文件以重试'
    : message
}

export function useTranscriptionUpload(input: {
  workspaceId: string
  projectId: string
  taskId: string
  canWrite: boolean
  onUploaded: (benchmark: JmBenchmark) => void
}): TranscriptionUploadState {
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<LeafUploadProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)

  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setUploading(false)
    setProgress(null)
    setError(null)
    setFileName(null)
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [input.workspaceId, input.projectId, input.taskId, input.canWrite])

  const upload = async (file: File): Promise<void> => {
    if (active.current) return
    if (!input.canWrite) {
      setError('当前账号为只读成员，不能上传对标视频')
      return
    }
    if (!input.taskId) {
      setError('请先保存口播任务草稿再上传对标视频')
      return
    }
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setUploading(true)
    setProgress(null)
    setError(null)
    setFileName(file.name)
    try {
      const benchmark = await uploadBenchmarkFile(input.workspaceId, input.projectId, input.taskId, file, {
        signal,
        onProgress(completed, total) {
          if (!signal.aborted) setProgress({ completed, total })
        },
      })
      if (!signal.aborted) input.onUploaded(benchmark)
    } catch (cause) {
      if (!signal.aborted) setError(failureMessage(cause))
    } finally {
      if (active.current === controller) {
        active.current = null
        setUploading(false)
        setProgress(null)
      }
    }
  }

  return { uploading, progress, error, fileName, upload: (file) => void upload(file) }
}
