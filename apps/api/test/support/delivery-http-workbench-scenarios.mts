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
  listArchives,
  sha256Hex,
  type DeliveryArchiveView,
  type DeliveryItemSpec,
} from './delivery-http-flow.mts'

type WorkbenchCase = {
  workbench: 'ic' | 'cy' | 'jm'
  kinds: [string, string][]
  labels: Record<string, string>
}

const workbenchCases: WorkbenchCase[] = [
  {
    workbench: 'ic',
    kinds: [
      ['canvas', 'image/png'],
      ['media', 'image/png'],
      ['scene', 'application/json'],
    ],
    labels: { canvas: '画布', media: '媒体', scene: '可编辑场景' },
  },
  {
    workbench: 'cy',
    kinds: [
      ['video', 'video/mp4'],
      ['subtitle', 'text/plain'],
      ['project', 'application/json'],
    ],
    labels: { video: '成片', subtitle: '字幕', project: '剪辑工程' },
  },
  {
    workbench: 'jm',
    kinds: [
      ['segment', 'video/mp4'],
      ['final', 'image/png'],
      ['draft', 'application/json'],
    ],
    labels: { segment: '分段视频', final: '合成成片', draft: '剪辑草稿' },
  },
]

type CaseFixture = {
  group: SyntheticGroup
  project: ProjectIdentity
  specs: DeliveryItemSpec[]
  archive: DeliveryArchiveView
}

async function createCaseArchive(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  workbenchCase: WorkbenchCase,
  caseIndex: number,
): Promise<CaseFixture> {
  const group = await createSyntheticGroup(
    ctx,
    `sh007-main-${workbenchCase.workbench}`,
    workbenchCase.workbench,
  )
  const project = await createNamedProject(ctx, group, `SH-007 ${workbenchCase.workbench} 项目`)
  const specs = workbenchCase.kinds.map(([kind, contentType], index) =>
    deliveryItemSpec(`item-${kind}`, kind, 100 + caseIndex * 10 + index, contentType),
  )
  const archive = await createArchive(ctx, group, project, specs, { archiveDate: '2026-12-23' })
  assert.equal(archive.status, 'complete')
  assert.equal(archive.archiveKey, null)
  assert.equal(archive.workbench, workbenchCase.workbench)
  assert.equal(archive.projectId, project.id)
  assert.equal(archive.archiveDate, '2026-12-23')
  assert.equal(archive.itemCount, specs.length)
  assert.equal(archive.uploadedCount, specs.length)
  assert.deepEqual(
    archive.items.map((item) => [item.itemKey, item.kind, item.kindLabel, item.status]),
    specs.map((spec) => [spec.itemKey, spec.kind, workbenchCase.labels[spec.kind], 'uploaded']),
  )
  assertManifestConsistent(archive)
  for (const [index, item] of archive.items.entries()) {
    const spec = specs[index]!
    assert.equal(item.sha256, sha256Hex(spec.bytes))
    assert.equal(item.byteSize, spec.bytes.length)
    assert.ok(item.versionId)
    const holds = platform.activeHolds(item.versionId)
    assert.ok(holds.includes(`delivery:${archive.id}:${item.id}`))
    assert.equal(platform.version(item.versionId)?.status, 'ready')
  }
  return { group, project, specs, archive }
}

async function verifyListings(ctx: PermissionContext, fixture: CaseFixture): Promise<void> {
  const { group, project, archive } = fixture
  const listed = await listArchives(ctx, group, project, '?date=2026-12-23')
  assert.equal(listed.status, 200)
  assertDeliverySafe(listed, group)
  const listBody = listed.body as {
    status: string
    date: string
    archives: { id: string; status: string; manifestSha256: string; itemCount: number }[]
  }
  assert.equal(listBody.status, 'ok')
  assert.equal(listBody.date, '2026-12-23')
  assert.equal(listBody.archives.length, 1)
  assert.equal(listBody.archives[0]!.id, archive.id)
  assert.equal(listBody.archives[0]!.status, 'complete')
  assert.equal(listBody.archives[0]!.manifestSha256, archive.manifestSha256)
  const otherDate = await listArchives(ctx, group, project, '?date=2026-12-22')
  assert.equal(otherDate.status, 200)
  assert.equal((otherDate.body as { archives: unknown[] }).archives.length, 0)
  const all = await listArchives(ctx, group, project)
  assert.equal(all.status, 200)
  assert.ok((all.body as { archives: { id: string }[] }).archives.some((entry) => entry.id === archive.id))
}

async function verifyDetailAndManifest(ctx: PermissionContext, fixture: CaseFixture): Promise<void> {
  const { group, project, archive } = fixture
  const detail = await getArchive(ctx, group, project, archive.id)
  assert.equal(detail.status, 200)
  assertDeliverySafe(detail, group)
  assert.deepEqual(archiveViewOf(detail, 200), archive)
  const manifestResponse = await ctx.client.request(
    `${deliveryPath(group, project.id)}/${archive.id}/manifest`,
    { cookie: group.account.cookie },
  )
  assert.equal(manifestResponse.status, 200)
  assertDeliverySafe(manifestResponse, group)
  const manifestBody = manifestResponse.body as {
    status: string
    manifest: DeliveryArchiveView['manifest']
    manifestSha256: string
  }
  assert.equal(manifestBody.status, 'ok')
  assert.equal(manifestBody.manifestSha256, archive.manifestSha256)
  assert.deepEqual(manifestBody.manifest, archive.manifest)
}

async function verifyGrantDownload(ctx: PermissionContext, fixture: CaseFixture): Promise<void> {
  const { group, project, specs, archive } = fixture
  const first = archive.items[0]!
  const { response: grantResponse, grant } = await issueDownloadGrant(
    ctx,
    group,
    project,
    archive.id,
    first.id,
  )
  assertDeliverySafe(grantResponse, group)
  assert.equal(grant.archiveId, archive.id)
  assert.equal(grant.itemId, first.id)
  assert.equal(grant.versionId, first.versionId)
  assert.equal(grant.method, 'GET')
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.renewedFromGrantId, null)
  assert.ok(Date.parse(grant.expiresAt) > Date.now())
  const downloaded = await fetchGrant(grant)
  assert.equal(downloaded.status, 200)
  assert.deepEqual(downloaded.bytes, specs[0]!.bytes)
  assert.equal(sha256Hex(downloaded.bytes), archive.manifest!.items[0]!.sha256)
}

async function verifyDefaultDate(ctx: PermissionContext): Promise<void> {
  const defaultGroup = await createSyntheticGroup(ctx, 'sh007-default-date', 'jm')
  const defaultProject = await createNamedProject(ctx, defaultGroup, 'SH-007 默认日期项目')
  const beforeDate = new Date().toISOString().slice(0, 10)
  const defaultArchive = await createArchive(ctx, defaultGroup, defaultProject, [
    deliveryItemSpec('final-default', 'final', 190, 'image/png'),
  ])
  const afterDate = new Date().toISOString().slice(0, 10)
  assert.ok([beforeDate, afterDate].includes(defaultArchive.archiveDate))
  const defaultListed = await listArchives(
    ctx,
    defaultGroup,
    defaultProject,
    `?date=${defaultArchive.archiveDate}`,
  )
  assert.equal(defaultListed.status, 200)
  assert.ok(
    (defaultListed.body as { archives: { id: string }[] }).archives.some(
      (entry) => entry.id === defaultArchive.id,
    ),
  )
}

export async function runWorkbenchArchivesScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  for (const [caseIndex, workbenchCase] of workbenchCases.entries()) {
    const fixture = await createCaseArchive(ctx, platform, workbenchCase, caseIndex)
    await verifyListings(ctx, fixture)
    await verifyDetailAndManifest(ctx, fixture)
    await verifyGrantDownload(ctx, fixture)
  }
  await verifyDefaultDate(ctx)
}
