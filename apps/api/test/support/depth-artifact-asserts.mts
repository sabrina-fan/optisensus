import assert from 'node:assert/strict'
import {
  createDepthArtifactForTest,
  depthArtifactsByJob,
  depthJobById,
  depthOutboxByWorkspace,
  type DepthArtifactProbeRow,
  type DepthOutboxProbeRow,
} from '../../../../infrastructure/database/support/depth-artifact-probe.mts'
import type { CanvasView, DepthHttpFixture, DepthJobView } from './depth-http-fixture.mts'
import type { ApiResponse } from './identity-http-client.mts'

export async function withTimeout<T>(promise: Promise<T>, label: string, ms = 6000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`等待超时：${label}`)), ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export function assertApiError(response: ApiResponse, status: number, code: string, message: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message })
}

export async function artifactsOf(fx: DepthHttpFixture, jobId: string): Promise<DepthArtifactProbeRow[]> {
  return depthArtifactsByJob(fx.canvasDb, jobId)
}

export async function outboxRows(fx: DepthHttpFixture): Promise<DepthOutboxProbeRow[]> {
  return depthOutboxByWorkspace(fx.canvasDb, fx.sc.group.workspaceId)
}

export async function newOutboxSince(
  fx: DepthHttpFixture,
  ids: ReadonlySet<string>,
): Promise<DepthOutboxProbeRow[]> {
  const rows = await outboxRows(fx)
  return rows.filter((row) => !ids.has(row.id))
}

export async function jobRow(fx: DepthHttpFixture, jobId: string): Promise<Record<string, unknown>> {
  const row = await depthJobById(fx.canvasDb, jobId)
  assert.ok(row, `任务不存在 ${jobId}`)
  return row
}

export function videoUrl(fx: DepthHttpFixture, projectId: string, jobId: string): string {
  const { workspaceId } = fx.sc.group
  return `${fx.harness.base}/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/depth-jobs/${jobId}/video`
}

export async function canvasSnapshot(fx: DepthHttpFixture, canvasId: string): Promise<CanvasView> {
  return await fx.openCanvas(canvasId)
}

export function assertCanvasUntouched(canvas: CanvasView): void {
  assert.equal(canvas.version, 1)
  assert.equal(canvas.document.nodes.length, 1)
  assert.equal(canvas.document.edges.length, 0)
  assert.equal(canvas.document.media.length, 1)
}

export function assertNoActiveHold(
  fx: DepthHttpFixture,
  events: readonly { action: string; outcome: string; versionId: string; holderId: string }[],
): void {
  for (const event of events) {
    if (event.action !== 'acquire') continue
    if (event.outcome === 'fault') continue
    assert.equal(fx.platform.isHeld(event.versionId, event.holderId), false, `存在悬挂持有 ${event.holderId}`)
  }
}

export function assertDownloadHeaders(
  headers: Headers,
  job: DepthJobView,
  artifact: DepthArtifactProbeRow,
  expectedTimeBase: { numerator: number; denominator: number },
): void {
  assert.ok(job.result)
  assert.equal(headers.get('content-type'), 'video/x-msvideo')
  assert.match(headers.get('content-disposition') ?? '', /^attachment; filename="depth-.*\.avi"$/u)
  assert.equal(headers.get('content-length'), String(artifact.bytes))
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('x-depth-frames'), String(artifact.frameCount))
  assert.equal(headers.get('x-depth-interval-ms'), String(artifact.frameIntervalMs))
  assert.equal(headers.get('x-depth-sha256'), artifact.sha256)
  assert.equal(headers.get('x-depth-timebase-numerator'), String(expectedTimeBase.numerator))
  assert.equal(headers.get('x-depth-timebase-denominator'), String(expectedTimeBase.denominator))
  assert.equal(headers.get('cache-control'), 'no-store')
}

export function assertCreatedArtifact(
  fx: DepthHttpFixture,
  job: DepthJobView,
  artifact: DepthArtifactProbeRow,
): void {
  assert.ok(job.result)
  assert.equal((artifact as unknown as Record<string, unknown>).data, undefined)
  assert.equal(artifact.jobId, job.id)
  assert.equal(artifact.workspaceId, fx.sc.group.workspaceId)
  assert.equal(artifact.ownerNamespace, fx.ns)
  assert.equal(artifact.projectId, fx.projectA.id)
  assert.equal(artifact.kind, 'depth_video')
  assert.equal(artifact.contentType, 'video/x-msvideo')
  assert.equal(artifact.bytes, job.result.depthVideo.bytes)
  assert.equal(artifact.sha256, job.result.depthVideo.sha256)
  assert.equal(artifact.frameCount, 6)
  assert.equal(artifact.frameIntervalMs, 100)
  assert.equal(artifact.width, 256)
  assert.equal(artifact.height, 144)
  assert.match(artifact.platformVersionId, /^av_/u)
  assert.ok(artifact.holderId.length > 0)
  assert.equal(artifact.timeBaseNumerator, 1)
  assert.equal(artifact.timeBaseDenominator, 10)
  assert.ok(artifact.createdAt instanceof Date)
}

export function assertArtifactVersionHeld(fx: DepthHttpFixture, artifact: DepthArtifactProbeRow): void {
  const version = fx.platform.version(artifact.platformVersionId)
  assert.ok(version)
  assert.equal(version.status, 'ready')
  assert.equal(version.sha256, artifact.sha256)
  assert.equal(version.byteSize, artifact.bytes)
  assert.equal(version.contentType, 'video/x-msvideo')
  assert.equal(version.retentionClass, 'result')
  assert.equal(version.ownerNamespace, fx.ns)
  assert.deepEqual(version.activeHolds, [artifact.holderId])
  assert.equal(fx.platform.isHeld(artifact.platformVersionId, artifact.holderId), true)
}

export function assertSettlementOutbox(
  fx: DepthHttpFixture,
  artifact: DepthArtifactProbeRow,
  outbox: DepthOutboxProbeRow,
): void {
  assert.equal(outbox.workspaceId, fx.sc.group.workspaceId)
  assert.equal(outbox.ownerNamespace, fx.ns)
  assert.equal(outbox.workbench, 'ic')
  assert.equal(outbox.platformVersionId, artifact.platformVersionId)
  assert.equal(outbox.operation, 'release')
  assert.equal(outbox.status, 'done')
  assert.equal(outbox.attempts, 0)
  assert.equal(outbox.leaseOwner, null)
  assert.equal(outbox.leaseExpiresAt, null)
  assert.ok(outbox.completedAt instanceof Date)
}

export function assertDownloadGrants(
  fx: DepthHttpFixture,
  grantsBefore: number,
  artifact: DepthArtifactProbeRow,
): void {
  const grants = fx.platform.readGrants.slice(grantsBefore)
  assert.equal(grants.length, 1)
  assert.equal(grants[0]?.versionId, artifact.platformVersionId)
  assert.equal(grants[0]?.ownerNamespace, fx.ns)
  assert.equal(grants[0]?.actorId, fx.sc.group.account.userId)
  assert.equal(grants[0]?.purpose, 'transfer')
}

export async function seedConflictArtifact(
  fx: DepthHttpFixture,
  jobId: string,
  conflictId: string,
): Promise<void> {
  await createDepthArtifactForTest(fx.canvasDb, {
    id: conflictId,
    jobId,
    workspaceId: fx.sc.group.workspaceId,
    ownerNamespace: fx.ns,
    projectId: fx.projectA.id,
    kind: 'depth_video',
    contentType: 'video/x-msvideo',
    bytes: 4,
    sha256: 'a'.repeat(64),
    frameCount: 3,
    frameIntervalMs: 100,
    width: 2,
    height: 2,
    platformVersionId: 'av_conflict_b3',
    holderId: 'holder-conflict-b3',
    timeBaseNumerator: 1,
    timeBaseDenominator: 10,
    createdAt: new Date(),
  })
}
