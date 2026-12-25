import { useState } from 'react'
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

  const upload = (file: File): void => {
    if (!input.canWrite) {
      setError('当前账号为只读成员，不能上传对标视频')
      return
    }
    if (!input.taskId) {
      setError('请先保存口播任务草稿再上传对标视频')
      return
    }
    setUploading(true)
    setProgress(null)
    setError(null)
    setFileName(file.name)
    uploadBenchmarkFile(input.workspaceId, input.projectId, input.taskId, file, (completed, total) => {
      setProgress({ completed, total })
    })
      .then((benchmark) => {
        setUploading(false)
        setProgress(null)
        input.onUploaded(benchmark)
      })
      .catch((cause: unknown) => {
        setUploading(false)
        setProgress(null)
        setError(transcriptionErrorMessage(cause))
      })
  }

  return { uploading, progress, error, fileName, upload }
}
