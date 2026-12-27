import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common'
import {
  connectGeneratedClient,
  type ConnectedBusinessClient,
  type BusinessModels,
} from '@optisensus/database'
import { IdentityService } from './identity.service.js'
import {
  enqueueJobInTransaction,
  releaseData,
  startJobInTransaction,
  withCapacity,
} from './executor-store.js'
import { ExecutorError, parseExecutorPools } from './executor-policy.js'
import { registerArtifactInTransaction } from './asset-store-generated.js'
import { scopeOf, type Run, type Scope, type Snapshot, type State } from './hypit-runs/types.js'
import { fail, missing, stale } from './hypit-runs/policy.js'
import { snapshotDigest } from './hypit-runs/snapshot.js'

type Tx = BusinessModels
type Row = Record<string, unknown>
const leaseMs = 180_000
const lease = () => ({ leaseUntil: new Date(Date.now() + leaseMs), leaseToken: randomUUID() })
const release = { leaseUntil: null, leaseToken: null }
const resources = {
  cpuCores: 1,
  memoryBytes: 1024 ** 3,
  tempDiskBytes: 1024 ** 3,
  gpuSlots: 0,
  gpuMemoryBytes: 0,
}
const pools = () => parseExecutorPools(process.env.OPTISENSUS_EXECUTOR_POOLS)
function record(row: Row | null) {
  if (!row) missing()
  return row as Run
}
function conflict(): never {
  return fail('HYPIT_KEY_CONFLICT', '该确认或请求标识已用于其他构建')
}
function available(expiresAt: Date) {
  return expiresAt.getTime() > Date.now()
}

async function save(tx: Tx, run: Run, state: State, data: Row) {
  const where = { id: run.id, revision: run.revision, state: run.state, leaseToken: run.leaseToken }
  const result = await tx.hypitBuildRun.updateMany({
    where,
    data: { ...data, state, revision: { increment: 1 } },
  })
  if (result.count !== 1) stale()
  return record(await tx.hypitBuildRun.findUnique({ where: { id: run.id } }))
}
async function finish(
  tx: Tx,
  run: Run,
  state: 'cancelled' | 'failed' | 'reconcile_required' | 'succeeded',
  code: string | null,
  output: Run['output'] = null,
) {
  const status = state === 'reconcile_required' ? 'failed' : state
  if (run.jobId)
    await tx.executorJob.update({ where: { id: run.jobId }, data: releaseData(status, new Date(), code) })
  return save(tx, run, state, { ...release, code, ...(output ? { output } : {}) })
}
async function reserve(tx: Tx, run: Run, requestKey: string) {
  const scope = scopeOf(run)
  const duplicate = await tx.hypitBuildRun.findFirst({ where: { ...scope, requestKey } })
  if (duplicate && duplicate.id !== run.id) conflict()
  if (run.requestKey !== null) {
    if (run.requestKey !== requestKey) conflict()
    return run
  }
  if (run.state !== 'prepared' || !available(run.expiresAt)) stale()
  const job = await enqueueJobInTransaction(
    tx,
    {
      scope,
      userId: scope.userId,
      now: new Date(),
      pools: pools(),
      request: { queue: 'render', heavy: true, resources },
    },
    'hypit_' + run.id,
  )
  return save(tx, run, 'queued', { jobId: job.id, requestKey })
}

async function next(tx: Tx) {
  const expired = await tx.hypitBuildRun.findFirst({
    where: {
      state: { in: ['running', 'built', 'publishing', 'cancel_requested'] },
      leaseUntil: { lte: new Date() },
    },
    orderBy: { leaseUntil: 'asc' },
  })
  if (expired) {
    const run = record(expired)
    if (run.state === 'cancel_requested') return finish(tx, run, 'cancelled', null)
    if (run.state === 'running') return finish(tx, run, 'reconcile_required', 'HYPIT_INTERRUPTED')
    return save(tx, run, run.state, lease())
  }
  const active = await tx.executorJob.count({ where: { queue: 'render', heavy: true, status: 'running' } })
  if (active > 0) return null
  const row = await tx.hypitBuildRun.findFirst({
    where: { state: 'queued' },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
  })
  if (!row) return null
  const run = record(row)
  if (!run.jobId) stale()
  await startJobInTransaction(tx, { scope: run, jobId: run.jobId, now: new Date(), pools: pools() })
  return save(tx, run, 'running', { ...lease(), attempt: run.attempt + 1 })
}
async function owned(tx: Tx, expected: Run) {
  const run = record(await tx.hypitBuildRun.findUnique({ where: { id: expected.id } }))
  if (
    !run.leaseToken ||
    run.leaseToken !== expected.leaseToken ||
    !run.leaseUntil ||
    !available(run.leaseUntil)
  )
    stale()
  return run
}
async function publish(tx: Tx, run: Run, versionId: string) {
  const proof = run.proof
  if (run.state !== 'publishing' || !proof) stale()
  const { sha256, bytes } = proof.video
  const fileName = 'hypit-' + run.id + '.mp4'
  const { asset, link } = await registerArtifactInTransaction(tx, {
    workspaceId: run.workspaceId,
    ownerNamespace: run.ownerNamespace,
    projectId: run.projectId,
    assetId: run.id,
    linkId: randomUUID(),
    assetName: fileName,
    category: 'video',
    purpose: 'output',
    platformVersionId: versionId,
    digest: sha256,
    byteSize: bytes,
    mediaType: 'video/mp4',
    fileName,
  })
  if (
    asset.id !== run.id ||
    asset.status !== 'active' ||
    link.sha256 !== sha256 ||
    link.byteSize !== bytes ||
    link.contentType !== 'video/mp4'
  )
    stale()
  return finish(tx, run, 'succeeded', null, { assetId: asset.id, versionId, sha256, bytes, fileName })
}

@Injectable()
export class HypitRunStore implements OnApplicationShutdown {
  private client?: Promise<ConnectedBusinessClient>
  constructor(
    @Inject(IdentityService) private readonly identity: {
      accessDatabaseUrls(): { assetsUrl: string | undefined }
    },
  ) {}
  private db() {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl) fail('HYPIT_RUNTIME_UNAVAILABLE', '工作单数据库未配置', 503)
    return (this.client ??= connectGeneratedClient('business', assetsUrl))
  }
  async onApplicationShutdown() {
    await (await this.client)?.$disconnect()
  }
  private async write<T>(work: (tx: Tx) => Promise<T>) {
    try {
      return await withCapacity(await this.db(), work)
    } catch (error) {
      if (error instanceof ExecutorError) fail('HYPIT_CAPACITY', '渲染容量不足，请稍后重试', 429)
      throw error
    }
  }
  async prepare(scope: Scope, snapshot: Snapshot) {
    const hash = snapshotDigest(scope, snapshot)
    const id = 'hbr_' + hash
    return this.write(async (tx) => {
      const prior = await tx.hypitBuildRun.findUnique({ where: { id } })
      const expiresAt = new Date(Date.now() + 30 * 60_000)
      if (prior) {
        const run = record(prior)
        if (run.state === 'prepared' && !available(run.expiresAt))
          return save(tx, run, 'prepared', { expiresAt })
        return run
      }
      return record(
        await tx.hypitBuildRun.create({
          data: {
            ...scopeOf(scope),
            id,
            snapshot,
            snapshotSha256: hash,
            canvasId: snapshot.source.canvasId,
            expiresAt,
          },
        }),
      )
    })
  }
  async find(scope: Scope, id: string) {
    return record(await (await this.db()).hypitBuildRun.findFirst({ where: { ...scopeOf(scope), id } }))
  }
  async list(scope: Scope, canvasId: string) {
    return (
      await (
        await this.db()
      ).hypitBuildRun.findMany({
        where: { ...scopeOf(scope), canvasId },
        take: 50,
        orderBy: { createdAt: 'desc' },
      })
    ).map(record)
  }
  async submit(run: Run, key: string) {
    return this.write(async (tx) =>
      reserve(tx, record(await tx.hypitBuildRun.findUnique({ where: { id: run.id } })), key),
    )
  }
  async cancel(expected: Run, revision: number) {
    return this.write(async (tx) => {
      const run = record(await tx.hypitBuildRun.findUnique({ where: { id: expected.id } }))
      if (run.revision !== revision) stale()
      if (['cancelled', 'failed', 'succeeded', 'cancel_requested'].includes(run.state)) return run
      if (run.state === 'queued') return finish(tx, run, 'cancelled', null)
      if (run.state !== 'running' && run.state !== 'built') stale()
      return save(tx, run, 'cancel_requested', {})
    })
  }
  claim() {
    return this.write(next)
  }
  async heartbeat(run: Run) {
    const changed = await (
      await this.db()
    ).hypitBuildRun.updateMany({
      where: {
        id: run.id,
        leaseToken: run.leaseToken,
        leaseUntil: { gt: new Date() },
        state: { in: ['running', 'built', 'publishing'] },
      },
      data: { leaseUntil: new Date(Date.now() + leaseMs) },
    })
    return changed.count === 1
  }
  advance(
    run: Run,
    nextState: 'built' | 'publishing',
    data: { proof: NonNullable<Run['proof']> } | { writeId: string },
  ) {
    return this.write(async (tx) => {
      const live = await owned(tx, run)
      if (live.state !== (nextState === 'built' ? 'running' : 'built')) stale()
      return save(tx, live, nextState, data)
    })
  }
  complete(run: Run, versionId: string) {
    return this.write(async (tx) => publish(tx, await owned(tx, run), versionId))
  }
  stop(run: Run, code: string) {
    return this.write(async (tx) => {
      const live = await owned(tx, run)
      if (live.state === 'cancel_requested') return finish(tx, live, 'cancelled', null)
      return finish(tx, live, live.state === 'publishing' ? 'reconcile_required' : 'failed', code)
    })
  }
}
