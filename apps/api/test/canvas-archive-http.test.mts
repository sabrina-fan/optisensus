import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  acceptInvitation,
} from './support/permissions-http-flow.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  canvasPath,
  createCanvas,
  listCanvases,
  openCanvas,
  renameCanvas,
  saveCanvasDocument,
  assertCanvasFailure,
} from './support/canvas-http-client.mts'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'
import {
  archiveImportBody,
  archiveImportPath,
  exportArchive,
  importArchive,
  parseArchiveImportRejected,
  requestArchiveImport,
} from './support/canvas-archive-http.mts'
import { canvasArchive, canvasArchiveDigests } from './support/canvas-archive-fixture.mts'
import { parseImportArchive, sha256Hex } from '../src/imports/index.ts'
import { assertFirstImport, assertSnapshotOfExported } from './support/canvas-archive-assertions.mts'

let harness: CanvasApiHarness
let ctx: FlowContext
let platform: NonNullable<CanvasApiHarness['platform']>

async function createGroup(label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(ctx, `ic001b-${label}@example.test`, `IC001B ${label}`)
  const workspaceId = await createWorkspace(ctx, `IC-001-B ${label} 空间`, account.email)
  const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

function platformRequestCount(
  since: number,
  method: string,
  pathMatches: (pathname: string) => boolean,
): number {
  return platform.requests.slice(since).filter((item) => item.method === method && pathMatches(item.pathname))
    .length
}

function assertMissingMediaReport(missing: ReturnType<typeof parseArchiveImportRejected>): void {
  assert.equal(missing.report.missingMedia.length, 1)
  assert.equal(missing.report.missingMedia[0]?.expectedPath, 'projects/legacy/files/audio_four.wav')
  assert.equal(missing.report.missingMedia[0]?.reason, 'member_missing')
  assert.match(missing.report.missingMedia[0]?.field ?? '', /nodes\[3\]\.metadata\.storageKey/u)
  assert.ok(
    missing.report.findings.some(
      (finding) => finding.code === 'MISSING_MEDIA' && finding.severity === 'error',
    ),
  )
  assert.equal(missing.report.projects.length, 1)
}

before(async () => {
  harness = await startCanvasApiHarness({ withPlatform: true, readGrantTtlSeconds: 30 })
  ctx = harness.ctx
  assert.ok(harness.platform)
  platform = harness.platform
})

after(async () => {
  await harness.stop()
})

test('IC-001-B 定制版 v3 归档导入、导出并再次导入核对关系、分组、摘要与版本', async () => {
  const group = await createGroup('roundtrip')
  const archive = canvasArchive()
  const requestsBefore = platform.requests.length
  const first = await importArchive(ctx, group, archive, {
    fileName: 'legacy-v3.zip',
    archiveSha256: sha256Hex(archive),
  })
  assertFirstImport(first)
  const canvas = first.canvases[0]!
  assert.equal(
    platformRequestCount(requestsBefore, 'POST', (path) => path === '/v1/storage/uploads'),
    4,
  )
  assert.equal(
    platformRequestCount(requestsBefore, 'POST', (path) => path.endsWith('/holds')),
    8,
  )
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  assert.deepEqual(await listCanvases(ctx, group), [
    {
      id: canvas.id,
      name: canvas.name,
      version: 1,
      status: 'active',
      createdAt: canvas.createdAt,
      updatedAt: canvas.updatedAt,
      deletedAt: null,
    },
  ])

  const exported = await exportArchive(ctx, group, canvas.id)
  assert.equal(exported.status, 200, exported.text)
  assert.equal(exported.headers.get('content-type'), 'application/zip')
  assert.equal(exported.headers.get('content-disposition'), `attachment; filename="canvas-${canvas.id}.zip"`)
  assert.equal(exported.headers.get('x-canvas-version'), '1')
  assert.equal(exported.headers.get('cache-control'), 'no-store')
  assertSnapshotOfExported(exported.bytes)

  const reimportedResult = await importArchive(ctx, group, exported.bytes, { fileName: 'exported.zip' })
  assert.equal(reimportedResult.canvases.length, 1)
  const reimported = reimportedResult.canvases[0]!
  assert.notEqual(reimported.id, canvas.id)
  assert.equal(reimported.version, 1)
  assert.equal(reimported.name, canvas.name)
  assert.equal(reimported.createdAt, canvas.createdAt)
  assert.deepEqual(reimported.document, canvas.document)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  assert.deepEqual(
    (await listCanvases(ctx, group)).map((item) => item.id).sort(),
    [canvas.id, reimported.id].sort(),
  )
})

test('IC-001-B 缺媒体归档展示报告且不写入，原项目可继续编辑保存导出', async () => {
  const group = await createGroup('missing')
  const imported = await importArchive(ctx, group, canvasArchive(), { fileName: 'base.zip' })
  const original = imported.canvases[0]!
  const beforeList = await listCanvases(ctx, group)
  const requestsBefore = platform.requests.length

  const missingResponse = await requestArchiveImport(ctx, group, canvasArchive({ omit: ['audio:four'] }), {
    fileName: 'missing-media.zip',
  })
  const missing = parseArchiveImportRejected(missingResponse)
  assertMissingMediaReport(missing)
  assert.deepEqual(await listCanvases(ctx, group), beforeList)
  assert.equal(platform.requests.length, requestsBefore)
  assert.deepEqual(await openCanvas(ctx, group, original.id), original)

  const renamed = await renameCanvas(ctx, group, {
    canvasId: original.id,
    expectedVersion: original.version,
    name: '失败后继续编辑',
  })
  assert.equal(renamed.version, original.version + 1)
  assert.equal(renamed.name, '失败后继续编辑')
  const editedDocument = {
    ...renamed.document,
    backgroundMode: 'dots' as const,
    viewport: { ...renamed.document.viewport, k: 0.75 },
  }
  const saved = await saveCanvasDocument(ctx, group, {
    canvasId: original.id,
    expectedVersion: renamed.version,
    document: editedDocument,
  })
  assert.equal(saved.version, renamed.version + 1)
  assert.equal(saved.document.backgroundMode, 'dots')
  assert.equal(saved.document.viewport.k, 0.75)
  assert.deepEqual(await openCanvas(ctx, group, original.id), saved)
  const exported = await exportArchive(ctx, group, original.id)
  assert.equal(exported.status, 200)
  assert.equal(exported.headers.get('x-canvas-version'), String(saved.version))
  const parsed = parseImportArchive(exported.bytes, { workbench: 'ic' })
  assert.equal(parsed.report.ready, true)
  const snapshot = parsed.projects[0]?.snapshot as Record<string, unknown>
  assert.equal((snapshot.viewport as Record<string, unknown>).k, 0.75)
  assert.equal(snapshot.backgroundMode, 'dots')
})

test('IC-001-B 错摘要、坏画布文档与归档摘要不符均拒绝且不写入', async () => {
  const group = await createGroup('reports')
  const imported = await importArchive(ctx, group, canvasArchive(), { fileName: 'base.zip' })
  const original = imported.canvases[0]!
  const beforeList = await listCanvases(ctx, group)
  const requestsBefore = platform.requests.length

  const corruptResponse = await requestArchiveImport(ctx, group, canvasArchive({ corruptDigest: true }), {
    fileName: 'corrupt-digest.zip',
  })
  const corrupt = parseArchiveImportRejected(corruptResponse)
  assert.equal(corrupt.report.digestMismatches.length, 1)
  assert.equal(corrupt.report.digestMismatches[0]?.path, 'projects/legacy/files/video_one.mp4')
  assert.equal(corrupt.report.digestMismatches[0]?.expected, '0'.repeat(64))
  assert.equal(corrupt.report.digestMismatches[0]?.actual, canvasArchiveDigests['video:one'])
  assert.deepEqual(await listCanvases(ctx, group), beforeList)

  const invalidResponse = await requestArchiveImport(ctx, group, canvasArchive({ invalidConnection: true }), {
    fileName: 'invalid-canvas.zip',
  })
  const invalid = parseArchiveImportRejected(invalidResponse)
  assert.equal(invalid.report.ready, false)
  assert.ok(
    invalid.report.findings.some(
      (finding) => finding.code === 'INVALID_CANVAS_PACKAGE' && finding.severity === 'error',
    ),
  )
  assert.deepEqual(await listCanvases(ctx, group), beforeList)

  const mismatchedSha = await requestArchiveImport(ctx, group, canvasArchive(), {
    archiveSha256: '0'.repeat(64),
  })
  const shaRejected = parseArchiveImportRejected(mismatchedSha)
  assert.ok(shaRejected.report.findings.some((finding) => finding.code === 'ARCHIVE_DIGEST_MISMATCH'))
  assert.deepEqual(await listCanvases(ctx, group), beforeList)
  assert.equal(platform.requests.length, requestsBefore)
  assert.deepEqual(await openCanvas(ctx, group, original.id), original)
})

test('IC-001-B 平台失败回滚无半成品，缺媒体版本导出 409 且无部分下载', async () => {
  const group = await createGroup('rollback')
  platform.failNext('complete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const failedComplete = await requestArchiveImport(ctx, group, canvasArchive(), { fileName: 'fail.zip' })
  assert.equal(failedComplete.status, 503)
  assert.equal((failedComplete.body as { code?: string }).code, 'PLATFORM_UNAVAILABLE')
  assert.deepEqual(await listCanvases(ctx, group), [])

  platform.failNext('hold', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const failedHold = await requestArchiveImport(ctx, group, canvasArchive(), { fileName: 'fail.zip' })
  assert.equal(failedHold.status, 503)
  assert.equal((failedHold.body as { code?: string }).code, 'PLATFORM_UNAVAILABLE')
  assert.deepEqual(await listCanvases(ctx, group), [])

  const recoveredStart = platform.requests.length
  const recovered = await importArchive(ctx, group, canvasArchive(), { fileName: 'retry.zip' })
  assert.equal(recovered.canvases.length, 1)
  const canvas = recovered.canvases[0]!
  assert.equal(canvas.version, 1)
  const versionId = platform.requests
    .slice(recoveredStart)
    .map((item) => /\/v1\/storage\/assets\/([^/]+)\/holds$/u.exec(item.pathname)?.[1])
    .find((value): value is string => value !== undefined)

  const created = await createCanvas(ctx, group, {
    name: '缺失媒体版本画布',
    document: canvasFixtureDocument(),
  })
  const missingExport = await exportArchive(ctx, group, created.id)
  assert.equal(missingExport.status, 409)
  const missingBody = missingExport.body as {
    code?: string
    message?: string
    issues?: { storageKey: string; path: string; code: string }[]
  }
  assert.equal(missingBody.code, 'CANVAS_MEDIA_UNAVAILABLE')
  assert.equal(typeof missingBody.message, 'string')
  assert.equal(missingBody.issues?.length, 4)
  assert.ok(missingBody.issues?.every((issue) => issue.code === 'MEDIA_VERSION_NOT_FOUND'))
  assert.match(missingExport.headers.get('content-type') ?? '', /application\/json/u)

  assert.ok(versionId)
  assert.equal(platform.markPendingDelete(versionId), true)
  const unavailable = await exportArchive(ctx, group, canvas.id)
  assert.equal(unavailable.status, 409)
  const unavailableBody = unavailable.body as {
    code?: string
    issues?: { storageKey: string; code: string }[]
  }
  assert.equal(unavailableBody.code, 'CANVAS_MEDIA_UNAVAILABLE')
  assert.equal(unavailableBody.issues?.length, 1)
  assert.equal(unavailableBody.issues?.[0]?.code, 'MEDIA_VERSION_NOT_FOUND')
  assert.match(unavailable.headers.get('content-type') ?? '', /application\/json/u)
})

test('IC-001-B 归档导入导出权限、跨空间隔离与未登录拒绝', async () => {
  const group = await createGroup('access')
  const imported = await importArchive(ctx, group, canvasArchive(), { fileName: 'access.zip' })
  const canvas = imported.canvases[0]!
  const viewer = await createActiveAccount(ctx, 'ic001b-viewer@example.test', 'IC001B 只读')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...group, account: viewer }

  const viewerImport = await requestArchiveImport(ctx, viewerGroup, canvasArchive())
  assertCanvasFailure(viewerImport, 403, 'ROLE_FORBIDDEN', [canvas.name, viewer.email])
  const viewerExport = await exportArchive(ctx, viewerGroup, canvas.id)
  assert.equal(viewerExport.status, 200)
  const parsed = parseImportArchive(viewerExport.bytes, { workbench: 'ic' })
  assert.equal(parsed.report.ready, true)
  assert.equal(parsed.projects[0]?.archiveFiles?.length, 4)

  const anonymousImport = await ctx.client.request(archiveImportPath(group), {
    method: 'POST',
    body: archiveImportBody(canvasArchive()),
  })
  assert.equal(anonymousImport.status, 401)
  const anonymousExport = await ctx.client.request(`${canvasPath(group, canvas.id)}/archive`)
  assert.equal(anonymousExport.status, 401)

  const outsider = await createGroup('outsider')
  const foreignExport = await exportArchive(ctx, outsider, canvas.id)
  assertCanvasFailure(foreignExport, 404, 'CANVAS_PROJECT_NOT_FOUND', [
    canvas.name,
    group.workspaceId,
    group.namespace,
  ])
  const beforeList = await listCanvases(ctx, group)
  const invalidBody = await ctx.client.request(archiveImportPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { archiveBase64: 'not-base64' },
  })
  assertCanvasFailure(invalidBody, 400, 'INVALID_CANVAS_INPUT')
  assert.deepEqual(await listCanvases(ctx, group), beforeList)
})
