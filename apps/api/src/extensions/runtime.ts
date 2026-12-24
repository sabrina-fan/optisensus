import {
  ExtensionError,
  type ExtensionAssetGrant,
  type ExtensionExecutionContext,
  type ExtensionProgress,
} from '@optisensus/extensions'
import { randomUUID } from 'node:crypto'
import type { ExtensionOutputLedger } from './outputs.ts'

export type ExtensionRuntimeOptions = {
  readonly ownerNamespace: string
  readonly taskId: string | undefined
  readonly attemptId: string | undefined
  readonly ledger: ExtensionOutputLedger
}

export type ExtensionRuntime = {
  readonly context: ExtensionExecutionContext
  readonly taskId: string
  readonly attemptId: string
}

function deniedAsset(assetVersionId: string): Promise<ExtensionAssetGrant> {
  return Promise.reject(
    new ExtensionError('EXTENSION_FORBIDDEN', '无权读取该素材', {
      reason: 'asset_not_bound',
      assetVersionId,
    }),
  )
}

export function createExtensionRuntime(options: ExtensionRuntimeOptions): ExtensionRuntime {
  const taskId = options.taskId ?? `task_${randomUUID()}`
  const attemptId = options.attemptId ?? `attempt_${randomUUID()}`
  const context: ExtensionExecutionContext = {
    taskId,
    attemptId,
    ownerNamespace: options.ownerNamespace,
    signal: new AbortController().signal,
    reportProgress: (_progress: ExtensionProgress) => undefined,
    readAsset: (assetVersionId: string) => deniedAsset(assetVersionId),
    registerOutput: async (output: unknown) => options.ledger.register(options.ownerNamespace, output),
  }
  return { context, taskId, attemptId }
}
