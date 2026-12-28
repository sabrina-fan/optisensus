import { runAdapter } from '../adapter.mts'
import {
  issueMediaReadGrant,
  type MediaPrimitiveCaller,
  type MediaPrimitiveSource,
  type MediaReadGrantRecord,
} from '../../../apps/api/src/media-primitives.ts'
import type { AssetOutboxDrainDeps } from '../../../apps/api/src/asset-outbox-drain.ts'
const { drainAssetOutboxRow } = await import('../../../apps/api/src/asset-outbox-drain.ts')
const { AccessError } = await import('../../../apps/api/src/access-policy.ts')
type Grant = {
  op: 'grant'
  caller: MediaPrimitiveCaller
  source: MediaPrimitiveSource
  grant: MediaReadGrantRecord
}
type Hold = {
  op: 'hold'
  caller: MediaPrimitiveCaller
  holder: string
  version: string
  response: 'ok' | 'gone' | 'offline'
}
const stamp = '2030-01-01T00:00:00Z'

async function read({ caller, source, grant }: Grant) {
  const calls: string[][] = []
  const result = await issueMediaReadGrant({
    caller,
    source,
    purpose: 'transfer',
    now: () => Date.parse(stamp),
    platform: {
      async issueReadGrant(actor, version, purpose) {
        calls.push([actor.ownerNamespace, actor.actorId, version, purpose])
        return grant
      },
    },
  })
  return {
    calls,
    result:
      result.kind === 'ok' ? result : { kind: result.kind, code: result.code, retryable: result.retryable },
  }
}

function holdPorts({ caller, holder, version, response }: Hold) {
  const acquire: string[][] = [],
    activate: string[] = [],
    reselect: string[] = [],
    done: string[] = [],
    retry: unknown[] = []
  const scope = { workspaceId: 'ws7', ownerNamespace: caller.ownerNamespace, workbench: 'ic' as const }
  const fields = {
    ...scope,
    holderId: holder,
    platformVersionId: version,
    createdAt: stamp,
    updatedAt: stamp,
  }
  const reference = {
    ...fields,
    id: 'ref7',
    assetId: 'asset7',
    versionLinkId: 'link7',
    projectId: 'project7',
  }
  const assetStore: AssetOutboxDrainDeps['assetStore'] = {
    async referenceByHolder() {
      return { ...reference, state: 'pending_hold' }
    },
    async activatePendingReference(ref) {
      activate.push(ref.referenceId)
      return { ...reference, state: 'active' }
    },
    async markPendingReselect(ref) {
      reselect.push(ref.referenceId)
      return { ...reference, state: 'needs_reselect' }
    },
    async markOutboxDone(id) {
      done.push(id)
      return true
    },
    async markOutboxAttempt(id, options) {
      retry.push([id, options?.errorCode])
      return true
    },
    async holderIsActive() {
      throw new Error('unexpected active holder check')
    },
  }
  const platform: AssetOutboxDrainDeps['platform'] = {
    async acquireHold(actor, id, key) {
      acquire.push([actor.ownerNamespace, actor.actorId, id, key])
      if (response === 'gone')
        throw new AccessError('ASSET_VERSION_UNAVAILABLE', 'gone', 409, 'platform_version_unavailable')
      if (response === 'offline')
        throw new AccessError('PLATFORM_UNAVAILABLE', 'offline', 503, 'platform_unavailable')
    },
    async releaseHold() {
      throw new Error('unexpected release')
    },
  }
  return { scope, fields, assetStore, platform, receipts: { acquire, activate, reselect, done, retry } }
}
async function hold(input: Hold) {
  const { scope, fields, assetStore, platform, receipts } = holdPorts(input)
  const { caller } = input
  const status = await drainAssetOutboxRow(
    { ...scope, caller, assetStore, platform },
    {
      ...fields,
      id: 'out7',
      operation: 'acquire',
      status: 'pending',
      attempts: 0,
      maxAttempts: 3,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      nextAttemptAt: null,
      lastErrorCode: null,
      deadLetteredAt: null,
      completedAt: null,
    },
  )
  return { status, ...receipts }
}
await runAdapter((input: Grant | Hold) => (input.op === 'grant' ? read(input) : hold(input)))
