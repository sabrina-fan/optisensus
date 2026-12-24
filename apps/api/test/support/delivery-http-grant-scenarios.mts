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
  archiveViewOf,
  assertDeliverySafe,
  assertManifestConsistent,
  createArchive,
  deliveryItemSpec,
  deliveryPath,
  fetchGrant,
  getArchive,
  issueDownloadGrant,
  platformCounts,
  sha256Hex,
  sleep,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemSpec,
  type DeliveryItemView,
} from './delivery-http-flow.mts'

type GrantFixture = {
  group: SyntheticGroup
  project: ProjectIdentity
  spec: DeliveryItemSpec
  archive: DeliveryArchiveView
  item: DeliveryItemView
  versionId: string
  holder: string
  uploadCounts: ReturnType<typeof platformCounts>
  grantPath: string
}

type InitialGrant = {
  grant: DeliveryGrantView
  countsAfterIssue: ReturnType<typeof platformCounts>
}

async function createGrantFixture(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<GrantFixture> {
  const group = await createSyntheticGroup(ctx, 'sh007-grant', 'cy')
  const project = await createNamedProject(ctx, group, 'SH-007 续签项目')
  const spec = deliveryItemSpec('video-main', 'video', 61, 'video/mp4')
  const archive = await createArchive(ctx, group, project, [spec], { archiveDate: '2026-12-19' })
  assertManifestConsistent(archive)
  const item = archive.items[0]!
  const versionId = item.versionId!
  const holder = `delivery:${archive.id}:${item.id}`
  assert.ok(platform.activeHolds(versionId).includes(holder))
  const uploadCounts = platformCounts(platform)
  const grantPath = `${deliveryPath(group, project.id)}/${archive.id}/items/${item.id}/download-grants`
  return { group, project, spec, archive, item, versionId, holder, uploadCounts, grantPath }
}

async function verifyInitialGrant(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: GrantFixture,
): Promise<InitialGrant> {
  const { response, grant } = await issueDownloadGrant(
    ctx,
    fixture.group,
    fixture.project,
    fixture.archive.id,
    fixture.item.id,
  )
  assertDeliverySafe(response, fixture.group)
  assert.equal(grant.archiveId, fixture.archive.id)
  assert.equal(grant.itemId, fixture.item.id)
  assert.equal(grant.versionId, fixture.versionId)
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.renewedFromGrantId, null)
  const immediate = await fetchGrant(grant)
  assert.equal(immediate.status, 200)
  assert.deepEqual(immediate.bytes, fixture.spec.bytes)
  const countsAfterIssue = platformCounts(platform)
  assert.deepEqual(countsAfterIssue, {
    ...fixture.uploadCounts,
    readGrants: fixture.uploadCounts.readGrants + 1,
  })
  return { grant, countsAfterIssue }
}

async function verifyActiveRenewRejected(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: GrantFixture,
  initial: InitialGrant,
): Promise<void> {
  const activeRenew = await ctx.client.request(`${fixture.grantPath}/${initial.grant.grantId}/renew`, {
    method: 'POST',
    cookie: fixture.group.account.cookie,
    body: {},
  })
  assert.equal(activeRenew.status, 409)
  assert.equal((activeRenew.body as { code: string }).code, 'DELIVERY_GRANT_ACTIVE')
  assert.deepEqual(platformCounts(platform), initial.countsAfterIssue)
}

async function verifyRenewal(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: GrantFixture,
  initial: InitialGrant,
): Promise<void> {
  await sleep(2600)
  const expiredLink = await fetchGrant(initial.grant)
  assert.equal(expiredLink.status, 403)
  assert.equal((JSON.parse(expiredLink.text) as { code: string }).code, 'GRANT_EXPIRED')
  const countsBeforeRenew = platformCounts(platform)
  const renewedResponse = await ctx.client.request(`${fixture.grantPath}/${initial.grant.grantId}/renew`, {
    method: 'POST',
    cookie: fixture.group.account.cookie,
    body: {},
  })
  assert.equal(renewedResponse.status, 201, renewedResponse.text)
  assertDeliverySafe(renewedResponse, fixture.group)
  const renewedBody = renewedResponse.body as { status: string; grant: DeliveryGrantView }
  assert.equal(renewedBody.status, 'ok')
  const renewed = renewedBody.grant
  assert.notEqual(renewed.grantId, initial.grant.grantId)
  assert.notEqual(renewed.url, initial.grant.url)
  assert.equal(renewed.archiveId, fixture.archive.id)
  assert.equal(renewed.itemId, fixture.item.id)
  assert.equal(renewed.versionId, fixture.versionId)
  assert.equal(renewed.purpose, 'transfer')
  assert.equal(renewed.method, 'GET')
  assert.equal(renewed.renewedFromGrantId, initial.grant.grantId)
  assert.ok(Date.parse(renewed.expiresAt) > Date.now())
  const countsAfterRenew = platformCounts(platform)
  assert.deepEqual(countsAfterRenew, {
    ...countsBeforeRenew,
    readGrants: countsBeforeRenew.readGrants + 1,
  })
  assert.equal(platform.activeHolds(fixture.versionId).includes(fixture.holder), true)
  assert.equal(platform.version(fixture.versionId)?.status, 'ready')
  const renewedDownload = await fetchGrant(renewed)
  assert.equal(renewedDownload.status, 200)
  assert.deepEqual(renewedDownload.bytes, fixture.spec.bytes)
  assert.equal(sha256Hex(renewedDownload.bytes), fixture.archive.manifest!.items[0]!.sha256)
  const oldStillExpired = await fetchGrant(initial.grant)
  assert.equal(oldStillExpired.status, 403)
  assert.equal((JSON.parse(oldStillExpired.text) as { code: string }).code, 'GRANT_EXPIRED')
  const detail = await getArchive(ctx, fixture.group, fixture.project, fixture.archive.id)
  const after = archiveViewOf(detail, 200)
  assert.equal(after.manifestSha256, fixture.archive.manifestSha256)
  assert.equal(after.generatedAt, fixture.archive.generatedAt)
  assert.deepEqual(
    after.items.map((entry) => [entry.id, entry.versionId]),
    [[fixture.item.id, fixture.versionId]],
  )
}

async function verifyGrantErrors(
  ctx: PermissionContext,
  fixture: GrantFixture,
  firstGrant: DeliveryGrantView,
): Promise<void> {
  const missingGrant = await ctx.client.request(`${fixture.grantPath}/dlg_missing/renew`, {
    method: 'POST',
    cookie: fixture.group.account.cookie,
    body: {},
  })
  assert.equal(missingGrant.status, 404)
  assert.equal((missingGrant.body as { code: string }).code, 'DELIVERY_GRANT_NOT_FOUND')
  const wrongItem = await ctx.client.request(
    `${deliveryPath(fixture.group, fixture.project.id)}/${fixture.archive.id}/items/dit_missing/download-grants/${firstGrant.grantId}/renew`,
    { method: 'POST', cookie: fixture.group.account.cookie, body: {} },
  )
  assert.equal(wrongItem.status, 404)
  assert.equal((wrongItem.body as { code: string }).code, 'DELIVERY_ITEM_NOT_FOUND')
  const wrongArchive = await ctx.client.request(
    `${deliveryPath(fixture.group, fixture.project.id)}/arc_missing/items/${fixture.item.id}/download-grants/${firstGrant.grantId}/renew`,
    { method: 'POST', cookie: fixture.group.account.cookie, body: {} },
  )
  assert.equal(wrongArchive.status, 404)
  assert.equal((wrongArchive.body as { code: string }).code, 'DELIVERY_ARCHIVE_NOT_FOUND')
}

export async function runGrantRenewalScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const fixture = await createGrantFixture(ctx, platform)
  const initial = await verifyInitialGrant(ctx, platform, fixture)
  await verifyActiveRenewRejected(ctx, platform, fixture, initial)
  await verifyRenewal(ctx, platform, fixture, initial)
  await verifyGrantErrors(ctx, fixture, initial.grant)
}
