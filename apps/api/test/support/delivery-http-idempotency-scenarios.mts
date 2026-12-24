import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import {
  archiveBody,
  archiveViewOf,
  assertDeliverySafe,
  assertManifestConsistent,
  deliveryItemSpec,
  getArchive,
  listArchives,
  platformCounts,
  requestCreateArchive,
  type DeliveryArchiveView,
  type DeliveryItemSpec,
} from './delivery-http-flow.mts'

type KeyedFixture = {
  group: SyntheticGroup
  project: ProjectIdentity
  spec: DeliveryItemSpec
  input: { archiveDate: string; archiveKey: string }
  first: DeliveryArchiveView
  afterFirst: ReturnType<typeof platformCounts>
}

async function createKeyedFixture(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<KeyedFixture> {
  const group = await createSyntheticGroup(ctx, 'sh007-idempotent', 'jm')
  const project = await createNamedProject(ctx, group, 'SH-007 幂等项目')
  const spec = deliveryItemSpec('final-keyed', 'final', 51, 'image/png')
  const input = { archiveDate: '2026-12-20', archiveKey: 'daily-export' }
  const before = platformCounts(platform)
  const firstResponse = await requestCreateArchive(ctx, group, project, archiveBody([spec], input))
  assertDeliverySafe(firstResponse, group)
  const first = archiveViewOf(firstResponse, 201)
  assert.equal(first.archiveKey, 'daily-export')
  assertManifestConsistent(first)
  const afterFirst = platformCounts(platform)
  assert.equal(afterFirst.uploadCreates - before.uploadCreates, 1)
  assert.equal(afterFirst.completes - before.completes, 1)
  return { group, project, spec, input, first, afterFirst }
}

async function verifyKeyReuse(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: KeyedFixture,
): Promise<void> {
  const secondResponse = await requestCreateArchive(
    ctx,
    fixture.group,
    fixture.project,
    archiveBody([fixture.spec], fixture.input),
  )
  assert.equal(secondResponse.status, 200)
  assertDeliverySafe(secondResponse, fixture.group)
  const secondBody = secondResponse.body as { status: string; reused: boolean; archive: DeliveryArchiveView }
  assert.equal(secondBody.status, 'ok')
  assert.equal(secondBody.reused, true)
  assert.deepEqual(secondBody.archive, fixture.first)
  assert.deepEqual(platformCounts(platform), fixture.afterFirst)
}

async function verifyKeyConflicts(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: KeyedFixture,
): Promise<void> {
  const differentSpec = deliveryItemSpec('final-keyed', 'final', 52, 'image/png')
  const conflict = await requestCreateArchive(
    ctx,
    fixture.group,
    fixture.project,
    archiveBody([differentSpec], fixture.input),
  )
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'DELIVERY_ARCHIVE_CONFLICT')
  const differentDate = await requestCreateArchive(
    ctx,
    fixture.group,
    fixture.project,
    archiveBody([fixture.spec], {
      archiveDate: '2026-12-19',
      archiveKey: 'daily-export',
    }),
  )
  assert.equal(differentDate.status, 409)
  assert.equal((differentDate.body as { code: string }).code, 'DELIVERY_ARCHIVE_CONFLICT')
  assert.deepEqual(platformCounts(platform), fixture.afterFirst)
}

async function verifyKeyLookup(ctx: PermissionContext, fixture: KeyedFixture): Promise<void> {
  const listed = await listArchives(ctx, fixture.group, fixture.project, '?date=2026-12-20')
  const archives = (listed.body as { archives: { id: string }[] }).archives
  assert.deepEqual(
    archives.map((entry) => entry.id),
    [fixture.first.id],
  )
  const detail = await getArchive(ctx, fixture.group, fixture.project, fixture.first.id)
  assert.deepEqual(archiveViewOf(detail, 200), fixture.first)
}

export async function runArchiveKeyScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const fixture = await createKeyedFixture(ctx, platform)
  await verifyKeyReuse(ctx, platform, fixture)
  await verifyKeyConflicts(ctx, platform, fixture)
  await verifyKeyLookup(ctx, fixture)
}
