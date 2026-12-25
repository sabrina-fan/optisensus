import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'

export type { ExecutionAttempt } from './platform.mts'
export * from './provider-auth.mts'
export * from './provider-execution.mts'
export * from './provider-storage.mts'

export function assertRecord(value: unknown, label: string): JsonRecord {
  if (!isRecord(value)) throw new IntegrationError('RECOVERY_RESPONSE_INVALID', `${label}不是对象`)
  return value
}
