import { Inject, Injectable } from '@nestjs/common'
import { AssetDatabaseService } from './asset-database.service.js'
import { drainAssetOutboxRow } from './asset-outbox-drain.js'
import type { HoldOutboxRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { DepthDatabaseService } from './depth-database.service.js'
import type { DepthHoldOutboxRecord, DepthStore } from './depth-store-types.js'
import { IdentityService } from './identity.service.js'
import { JmDatabaseService } from './jm-database.service.js'
import { drainOutboxEntry } from './jm/outbox.js'
import type { JmStore } from './jm-store-types.js'
import type { JmHoldOutboxRecord } from './jm/types.js'
import { logStructured } from './observability-log.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { WORKER_CONFIG, type WorkerConfig } from './worker-config.js'
import { startLeaseHeartbeat } from './worker-lease-heartbeat.js'

const OUTBOX_ACTOR_ID = 'outbox-worker'

function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_.:-]{1,80}$/u.test(code) ? code : undefined
}

async function runBounded<T>(
  items: readonly T[],
  shouldStop: () => boolean,
  concurrency: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items]
  const width = Math.min(Math.max(1, concurrency), Math.max(1, queue.length))
  const worker = async (): Promise<void> => {
    while (!shouldStop()) {
      const item = queue.shift()
      if (item === undefined) return
      await run(item)
    }
  }
  await Promise.all(Array.from({ length: width }, () => worker()))
}

@Injectable()
export class OutboxWorkerService {
  constructor(
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(JmDatabaseService) private readonly jm: JmDatabaseService,
    @Inject(DepthDatabaseService) private readonly depthDb: DepthDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
  ) {}

  private platformClient(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private async claimAssetLease(store: AssetStore, row: HoldOutboxRecord): Promise<HoldOutboxRecord | null> {
    const now = new Date()
    return store.claimOutboxLease(
      row.id,
      this.config.workerId,
      now,
      new Date(now.getTime() + this.config.leaseMs),
    )
  }

  private async drainAsset(
    store: AssetStore,
    platform: PlatformAssetsClient,
    row: HoldOutboxRecord,
  ): Promise<void> {
    const stopHeartbeat = startLeaseHeartbeat({
      leaseMs: this.config.leaseMs,
      renew: () =>
        store.renewOutboxLease(
          row.id,
          this.config.workerId,
          new Date(),
          new Date(Date.now() + this.config.leaseMs),
          row.leaseToken,
        ),
    })
    try {
      await drainAssetOutboxRow(
        {
          assetStore: store,
          platform,
          caller: { ownerNamespace: row.ownerNamespace, actorId: OUTBOX_ACTOR_ID },
          workspaceId: row.workspaceId,
          ownerNamespace: row.ownerNamespace,
        },
        row,
      )
    } finally {
      stopHeartbeat()
      await store.releaseOutboxLease(row.id, this.config.workerId, row.leaseToken).catch(() => undefined)
    }
  }

  private async drainJm(
    store: JmStore,
    platform: PlatformAssetsClient,
    row: JmHoldOutboxRecord,
  ): Promise<void> {
    const stopHeartbeat = startLeaseHeartbeat({
      leaseMs: this.config.leaseMs,
      renew: () =>
        store.renewOutboxLease(
          row.id,
          this.config.workerId,
          new Date(),
          new Date(Date.now() + this.config.leaseMs),
          row.leaseToken,
        ),
    })
    try {
      await drainOutboxEntry(
        { platform, store, now: () => new Date() },
        {
          userId: OUTBOX_ACTOR_ID,
          scope: {
            workspaceId: row.workspaceId,
            ownerNamespace: row.ownerNamespace,
            workbench: row.workbench,
          },
        },
        row,
      )
    } finally {
      stopHeartbeat()
      await store
        .releaseOutboxLease(row.id, this.config.workerId, new Date(), row.leaseToken)
        .catch(() => undefined)
    }
  }

  private async drainDepth(
    store: DepthStore,
    platform: PlatformAssetsClient,
    row: DepthHoldOutboxRecord,
  ): Promise<void> {
    const stopHeartbeat = startLeaseHeartbeat({
      leaseMs: this.config.leaseMs,
      renew: () =>
        store.renewOutboxLease(
          row.id,
          this.config.workerId,
          new Date(),
          new Date(Date.now() + this.config.leaseMs),
        ),
    })
    try {
      try {
        await platform.releaseHold(
          { ownerNamespace: row.ownerNamespace, actorId: OUTBOX_ACTOR_ID },
          row.platformVersionId,
          row.holderId,
        )
        await store.markOutboxDone(row.id, new Date())
      } catch {
        await store.markOutboxAttempt(row.id, new Date()).catch(() => undefined)
      }
    } finally {
      stopHeartbeat()
      await store.releaseOutboxLease(row.id, this.config.workerId, new Date()).catch(() => undefined)
    }
  }

  private async tickAsset(shouldStop: () => boolean): Promise<void> {
    const store = await this.assets.store()
    const platform = this.platformClient()
    const rows = await store.claimableOutbox(new Date(), this.config.outboxLimit)
    await runBounded(rows, shouldStop, this.config.outboxConcurrency, async (row) => {
      const claimed = await this.claimAssetLease(store, row)
      if (claimed === null) return
      try {
        await this.drainAsset(store, platform, claimed)
      } catch (error) {
        logStructured('warn', 'worker.asset_outbox_failed', {
          workerId: this.config.workerId,
          outboxId: claimed.id,
          errorName: error instanceof Error ? error.name : 'Unknown',
          ...(errorCodeOf(error) === undefined ? {} : { errorCode: errorCodeOf(error) }),
        })
      }
    })
  }

  private async tickJm(shouldStop: () => boolean): Promise<void> {
    const store = await this.jm.store()
    const platform = this.platformClient()
    const rows = await store.claimableOutbox(new Date(), this.config.outboxLimit)
    await runBounded(rows, shouldStop, this.config.outboxConcurrency, async (row) => {
      const now = new Date()
      const claimed = await store.claimOutboxLease(
        row.id,
        this.config.workerId,
        now,
        new Date(now.getTime() + this.config.leaseMs),
      )
      if (claimed === null) return
      try {
        await this.drainJm(store, platform, claimed)
      } catch (error) {
        logStructured('warn', 'worker.jm_outbox_failed', {
          workerId: this.config.workerId,
          outboxId: claimed.id,
          errorName: error instanceof Error ? error.name : 'Unknown',
          ...(errorCodeOf(error) === undefined ? {} : { errorCode: errorCodeOf(error) }),
        })
      }
    })
  }

  private async tickDepth(shouldStop: () => boolean): Promise<void> {
    const store = await this.depthDb.store()
    const platform = this.platformClient()
    const rows = await store.claimableOutbox(new Date(), this.config.outboxLimit)
    for (const row of rows) {
      if (shouldStop()) return
      const now = new Date()
      const claimed = await store.claimOutboxLease(
        row.id,
        this.config.workerId,
        now,
        new Date(now.getTime() + this.config.leaseMs),
      )
      if (claimed === null) continue
      try {
        await this.drainDepth(store, platform, claimed)
      } catch (error) {
        logStructured('warn', 'worker.depth_outbox_failed', {
          workerId: this.config.workerId,
          outboxId: claimed.id,
          errorName: error instanceof Error ? error.name : 'Unknown',
          ...(errorCodeOf(error) === undefined ? {} : { errorCode: errorCodeOf(error) }),
        })
      }
    }
  }

  async tick(shouldStop: () => boolean): Promise<void> {
    const kinds: readonly [string, () => Promise<void>][] = [
      ['asset', () => this.tickAsset(shouldStop)],
      ['jm', () => this.tickJm(shouldStop)],
      ['depth', () => this.tickDepth(shouldStop)],
    ]
    const results = await Promise.allSettled(kinds.map(([, run]) => run()))
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') return
      const error: unknown = result.reason
      logStructured('warn', `worker.${kinds[index]?.[0] ?? 'outbox'}_tick_failed`, {
        workerId: this.config.workerId,
        errorName: error instanceof Error ? error.name : 'Unknown',
        ...(errorCodeOf(error) === undefined ? {} : { errorCode: errorCodeOf(error) }),
      })
    })
  }
}
