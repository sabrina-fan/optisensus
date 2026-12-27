import { randomUUID } from 'node:crypto'
import type { WriteGrantIdentity } from './asset-preview-write-platform.js'
import { accessFail, AccessError, isIdentifier } from './access-policy.js'
import type { VersionLinkRecord } from './asset-records.js'
import type { DeriveInput, DeriveResult } from './canvas-derive-types.js'
import type { TaskRecord } from './task-records.js'
import { canvasDeriveDigest, claimCanvasDerive } from './task-store-derive.js'
import type { TaskStore } from './task-store.js'

export type DeriveUsage = { executionId: string; usageId: string; measured: Readonly<Record<string, number>> }

export function conflict(): never {
  return accessFail('CANVAS_DERIVE_CONFLICT', '派生请求与原单不一致', 409, 'canvas_derive_conflict')
}

export async function deriveIntent({ scope, canvasId, body, tasks }: DeriveInput) {
  const { workspaceId, ownerNamespace, workbench, userId } = scope
  const taskScope = { workspaceId, ownerNamespace, workbench, projectId: canvasId }
  const { requestId: intentKey, ...requestJson } = body
  const request = { scope: taskScope, userId, requestJson }
  const digest = canvasDeriveDigest(request)
  const id = await tasks.findIntent(taskScope, 'canvas.derive', intentKey)
  const task = id ? await tasks.findTask(taskScope, id) : null
  if (id && (!task || task.createdByUserId !== userId || task.requestDigest !== digest)) return conflict()
  return { task, create: { ...request, digest, intentKey } }
}

export async function ensureTask(
  tasks: TaskStore,
  intent: Awaited<ReturnType<typeof deriveIntent>>,
  link: VersionLinkRecord,
) {
  if (intent.task) return intent.task
  const result = await tasks.createCanvasDerive({
    ...intent.create,
    taskId: `tsk_${randomUUID()}`,
    traceId: randomUUID(),
    now: new Date(),
    source: {
      assetId: link.assetId,
      versionId: link.platformVersionId,
      sha256: link.sha256,
      byteSize: link.byteSize,
      objectVersion: link.platformVersionId,
    },
  })
  if (result.kind === 'conflict') return conflict()
  return result.task
}

class LostLease extends Error {}

export class DeriveLease {
  constructor(
    private readonly tasks: TaskStore,
    public task: TaskRecord,
  ) {}
  async update(data: Record<string, unknown>, usage?: DeriveUsage) {
    const changed = await this.tasks.transaction((tx) =>
      claimCanvasDerive(tx, this.task, data, new Date(), usage),
    )
    if (!changed) throw new LostLease()
    this.task = changed
  }
  async recordTransfer(write: WriteGrantIdentity, expiresAt: Date, dispatch: boolean) {
    const { grantId, writeId, maxBytes, contentType } = write
    if (!isIdentifier(grantId) || !isIdentifier(writeId)) return conflict()
    const data = dispatch
      ? { status: 'dispatching', submissionUnknown: true, localAttempts: this.task.localAttempts + 1 }
      : {}
    const changed = await this.tasks.transaction(async (tx) => {
      const now = new Date()
      const next = await claimCanvasDerive(
        tx,
        this.task,
        { ...data, outputJson: { writeId, contentType } },
        now,
      )
      if (!next) throw new LostLease()
      await tx.insertEvent(
        next,
        next.id,
        'canvas.derive.transfer',
        { grantId, writeId, maxBytes, contentType, expiresAt: expiresAt.toISOString() },
        now,
      )
      return next
    })
    this.task = changed
  }
  async transferRecord() {
    const events = await this.tasks.transaction((tx) => tx.listEvents(this.task, this.task.id, 0))
    return events.findLast((event) => event.type === 'canvas.derive.transfer')?.payload
  }
  async fence() {
    const { id, leaseOwner, leaseToken } = this.task
    if (
      !leaseOwner ||
      !(await this.tasks.renewTaskLease(id, leaseOwner, leaseExpiry(), { token: leaseToken }))
    )
      throw new LostLease()
  }
}

function leaseExpiry() {
  return new Date(Date.now() + 60_000)
}

export async function withDeriveLease(
  tasks: TaskStore,
  task: TaskRecord,
  run: (lease: DeriveLease) => Promise<DeriveResult>,
): Promise<DeriveResult> {
  const owner = randomUUID()
  const current = await tasks.claimTaskLease(task.id, owner, new Date(), leaseExpiry())
  if (!current) return { status: 'pending' }
  try {
    return await run(new DeriveLease(tasks, current))
  } catch (error) {
    if (error instanceof AccessError && error.code === 'PLATFORM_UNAVAILABLE') return { status: 'pending' }
    if (error instanceof LostLease) return { status: 'pending' }
    throw error
  } finally {
    await tasks.releaseTaskLease(task.id, owner, current.leaseToken)
  }
}
