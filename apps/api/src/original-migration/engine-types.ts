import type { Adapter } from './adapter-types.ts'
import type { MigrationSourceKind } from './types.ts'

export type MigrationRunOptions = {
  readonly adapters?: Partial<Record<MigrationSourceKind, Adapter>>
  readonly owner?: string
  readonly leaseTtlMs?: number
}
