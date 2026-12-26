import { JmError } from './errors.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { advanceProgress } from './transcription-policy.ts'
import type { JmTranscriptionRecord } from './types.ts'

export type TranscriptionFailure = {
  code: string
  message: string
  now: Date
}

export function errorCodeOf(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && code.length > 0) return code
  }
  return error instanceof JmError ? error.code : 'SPEECH_REQUEST_FAILED'
}

export function errorMessageOfSafe(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return '转写服务暂不可用'
}

export async function failTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  failure: TranscriptionFailure,
): Promise<JmTranscriptionRecord> {
  const progress = advanceProgress(row.progress, {
    stage: 'failed',
    message: `提取失败：${failure.message}`,
    now: failure.now,
  })
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now: failure.now,
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    status: 'failed',
    progress,
    error: { code: failure.code, message: failure.message },
    completedAt: failure.now.toISOString(),
  })
}
