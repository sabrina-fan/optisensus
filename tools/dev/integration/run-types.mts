import { IntegrationError, redactSecrets, type JsonRecord } from './safety.mts'
import type { BatchContext } from './prepare-ops.mts'
import type { StartedBatchServices } from './services.mts'

export type BatchLetter = 'a' | 'b'

type BatchSlot = { runId: string; workspace: string }

export type RunState = {
  repoRoot: string
  runtimeRoot: string
  workdir: string
  evidenceDir: string
  baseRunId: string
  target: 'local-synthetic'
  batch: Record<BatchLetter, BatchSlot>
  prepared: Record<BatchLetter, boolean>
  contexts: Partial<Record<BatchLetter, BatchContext>>
  services: Partial<Record<BatchLetter, StartedBatchServices>>
  evidence: JsonRecord
  failures: JsonRecord[]
  preCleanupEvidence: Partial<Record<BatchLetter, string>>
  secretList: string[]
  startedAt: string
}

export const BATCH_LETTERS: readonly BatchLetter[] = ['a', 'b']

export function otherLetter(letter: BatchLetter): BatchLetter {
  return letter === 'a' ? 'b' : 'a'
}

export function contextOf(state: RunState, letter: BatchLetter): BatchContext {
  const context = state.contexts[letter]
  if (context === undefined) {
    throw new IntegrationError('BATCH_NOT_PREPARED', `批次 ${letter} 尚未准备`)
  }
  return context
}

export function errorRecord(
  phase: string,
  resource: string,
  error: unknown,
  secrets: readonly string[],
): JsonRecord {
  const message = error instanceof Error ? error.message : String(error)
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined
  return {
    phase,
    resource,
    ...(code === undefined ? {} : { code }),
    message: redactSecrets(message, secrets).slice(0, 400),
  }
}
