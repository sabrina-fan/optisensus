import { useState } from 'react'
import {
  fetchPunctuationPreview,
  transcriptionErrorMessage,
} from '../../../../../../lib/jm-transcription-client.ts'
import type { JmPunctuationPreview } from '../../../../../../lib/jm-transcription-types.ts'

export type PunctuationPreviewState = {
  busy: boolean
  message: string | null
  error: string | null
  result: JmPunctuationPreview | null
  run: () => void
}

const FALLBACK_CHANGED = '已辅助补标点，未改字词。请核对后点击保存全部修改。'
const FALLBACK_UNCHANGED = '现有标点已保留；没有可靠断句的位置请手动补充。'

function previewMessage(result: JmPunctuationPreview): string {
  if (result.note.length > 0) return result.note
  return result.changed ? FALLBACK_CHANGED : FALLBACK_UNCHANGED
}

export function usePunctuationPreview(input: {
  workspaceId: string
  projectId: string
  taskId: string
  canWrite: boolean
  script: string
  onScriptChange: (value: string) => void
}): PunctuationPreviewState {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<JmPunctuationPreview | null>(null)

  const run = (): void => {
    if (!input.canWrite) {
      setError('当前账号为只读成员，不能补全标点')
      return
    }
    if (!input.taskId) {
      setError('请先保存口播任务草稿再补全标点')
      return
    }
    setBusy(true)
    setError(null)
    setMessage(null)
    fetchPunctuationPreview(input.workspaceId, input.projectId, input.taskId, input.script)
      .then((preview) => {
        setBusy(false)
        setResult(preview)
        if (preview.changed) input.onScriptChange(preview.text)
        setMessage(previewMessage(preview))
      })
      .catch((cause: unknown) => {
        setBusy(false)
        setError(transcriptionErrorMessage(cause))
      })
  }

  return { busy, message, error, result, run }
}
