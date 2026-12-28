import { randomUUID } from 'node:crypto'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import type { PersonalAssetStore } from './store.js'
import type { PersonalAssetContext, PersonalAssetScope } from './types.js'

export type PersonalAssetOperations = {
  platform: PlatformAssetsClient
  caller: PlatformCaller
  store: PersonalAssetStore
  scope: PersonalAssetScope
}

export function newEntryId(): string {
  return `cae_${randomUUID()}`
}

export function newReferenceId(): string {
  return `car_${randomUUID()}`
}

export function newReceiptId(): string {
  return `prc_${randomUUID()}`
}

export function newVersionRecordId(): string {
  return `pav_${randomUUID()}`
}

export function scopeOf(context: PersonalAssetContext): PersonalAssetScope {
  return {
    userId: context.userId,
    workspaceId: context.workspaceId,
    ownerNamespace: context.ownerNamespace,
    workbench: context.workbench,
  }
}

export function callerOf(scope: PersonalAssetScope): PlatformCaller {
  return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
}

export function entryHolder(entryId: string): string {
  return `personal-entry:${entryId}`
}

export function referenceHolder(referenceId: string, generation = 1): string {
  if (generation <= 1) return `personal-ref:${referenceId}`
  return `personal-ref:${referenceId}:g${generation}:${randomUUID().slice(0, 8)}`
}
