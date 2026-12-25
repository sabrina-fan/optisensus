import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { buildZip } from './imports-zip-builder.mts'
import {
  createActiveAccount,
  grantEntitlement,
  inviteMember,
  acceptInvitation,
} from './permissions-http-flow.mts'
import {
  createIcWorkspace,
  exportZip,
  fetchReadGrant,
  importZip,
  listPersonal,
  personalPath,
  requestPersonal,
  sha256Hex,
  sharedVideoPackage,
  type IcWorkspace,
  type PersonalAssetEntryView,
  type PersonalAssetReceipt,
} from './personal-assets-http-setup.mts'

function assertError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  assert.equal((response.body as { code?: string }).code, code)
}

function textAsset(title: string): Record<string, unknown> {
  return {
    kind: 'text',
    title,
    coverUrl: '',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    data: { content: '合成内容' },
  }
}

function packageJson(assets: unknown[], files: unknown[]): string {
  return JSON.stringify({ app: 'infinite-canvas', version: 1, assets, files })
}

export async function runInvalidImportScenario(ctx: FlowContext, workspace: IcWorkspace): Promise<void> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const before = await listPersonal(ctx, cookie, workspaceId)
  const fixture = sharedVideoPackage()
  const corrupt = buildZip([
    {
      name: 'assets.json',
      data: JSON.stringify({ app: 'infinite-canvas', version: 1, assets: [textAsset('x')], files: [] }),
      corruptCrc: true,
    },
  ])
  assertError(await importZip(ctx, cookie, workspaceId, corrupt), 400, 'PERSONAL_ASSET_PACKAGE_INVALID')
  assertError(
    await importZip(ctx, cookie, workspaceId, fixture.archive, { archiveSha256: '0'.repeat(64) }),
    400,
    'PERSONAL_ASSET_PACKAGE_INVALID',
  )
  const missingMember = buildZip([
    {
      name: 'assets.json',
      data: packageJson(
        [textAsset('x')],
        [{ storageKey: 'k', path: 'files/missing.png', mimeType: 'image/png', bytes: 10 }],
      ),
    },
  ])
  assertError(await importZip(ctx, cookie, workspaceId, missingMember), 400, 'PERSONAL_ASSET_PACKAGE_INVALID')
  const traversal = buildZip([{ name: '../evil.txt', data: 'x' }])
  assertError(await importZip(ctx, cookie, workspaceId, traversal), 400, 'PERSONAL_ASSET_PACKAGE_INVALID')
  const badBase64 = await requestPersonal(ctx, cookie, workspaceId, '/import', {
    body: { fileName: 'x.zip', contentBase64: 'not-base64' },
  })
  assertError(badBase64, 400, 'PERSONAL_ASSET_INVALID_INPUT')
  const unknownKey = await requestPersonal(ctx, cookie, workspaceId, '/import', {
    body: { fileName: 'x.zip', contentBase64: fixture.archive.toString('base64'), extra: 1 },
  })
  assertError(unknownKey, 400, 'PERSONAL_ASSET_INVALID_INPUT')
  const tooLarge = await requestPersonal(ctx, cookie, workspaceId, '/import', {
    body: { fileName: 'big.zip', contentBase64: Buffer.alloc(520 * 1024, 1).toString('base64') },
  })
  assertError(tooLarge, 413, 'PERSONAL_ASSET_PACKAGE_TOO_LARGE')
  const after = await listPersonal(ctx, cookie, workspaceId)
  assert.deepEqual(
    after.entries.map((entry) => entry.id),
    before.entries.map((entry) => entry.id),
  )
  assert.deepEqual(after.receipt, before.receipt)
}

async function assertViewerReadOnly(
  ctx: FlowContext,
  viewerCookie: string,
  workspace: IcWorkspace,
  ownerEntries: PersonalAssetEntryView[],
): Promise<void> {
  const { workspaceId } = workspace
  const listed = await listPersonal(ctx, viewerCookie, workspaceId)
  assert.equal(listed.entries.length, 0)
  assert.equal(listed.receipt.entryCount, 0)
  const ownerEntryId = ownerEntries[0]!.id
  const created = await requestPersonal(ctx, viewerCookie, workspaceId, '/entries', {
    body: { kind: 'text', title: '查看者不可写', content: 'x' },
  })
  assertError(created, 403, 'ROLE_FORBIDDEN')
  assertError(
    await requestPersonal(ctx, viewerCookie, workspaceId, `/entries/${ownerEntryId}/delete`, { body: {} }),
    403,
    'ROLE_FORBIDDEN',
  )
  assertError(
    await importZip(ctx, viewerCookie, workspaceId, sharedVideoPackage().archive),
    403,
    'ROLE_FORBIDDEN',
  )
  assertError(
    await requestPersonal(ctx, viewerCookie, workspaceId, '/reconcile', { body: {} }),
    403,
    'ROLE_FORBIDDEN',
  )
  const exported = await exportZip(ctx, viewerCookie, workspaceId)
  assertError(exported, 400, 'PERSONAL_ASSET_EXPORT_EMPTY')
  const grant = await fetchReadGrant(ctx, viewerCookie, workspaceId, ownerEntryId, 'preview')
  assert.equal(grant.status, 404)
  assert.equal(grant.bytes.length, 0)
}

async function assertViewerIsolation(
  ctx: FlowContext,
  owner: IcWorkspace,
  ownerEntries: PersonalAssetEntryView[],
): Promise<void> {
  const viewer = await createActiveAccount(ctx, 'ic011-viewer@example.test', 'IC011 查看者')
  const invitationId = await inviteMember(
    ctx,
    owner.account.cookie,
    owner.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  await assertViewerReadOnly(ctx, viewer.cookie, owner, ownerEntries)
}

async function assertOutsiderIsolation(
  ctx: FlowContext,
  owner: IcWorkspace,
  ownerEntries: PersonalAssetEntryView[],
  ownerReceipt: PersonalAssetReceipt,
): Promise<void> {
  const outsider = await createIcWorkspace(ctx, 'outsider')
  const outsiderList = await listPersonal(ctx, outsider.account.cookie, outsider.workspaceId)
  assert.equal(outsiderList.entries.length, 0)
  assertError(
    await exportZip(ctx, outsider.account.cookie, outsider.workspaceId),
    400,
    'PERSONAL_ASSET_EXPORT_EMPTY',
  )
  const crossList = await requestPersonal(ctx, outsider.account.cookie, owner.workspaceId, '', {
    method: 'GET',
  })
  assert.equal(crossList.status, 403)
  assert.ok(!crossList.text.includes('湖畔提示词'))
  const ownerEntryId = ownerEntries[0]!.id
  assertError(
    await requestPersonal(
      ctx,
      outsider.account.cookie,
      outsider.workspaceId,
      `/entries/${ownerEntryId}/delete`,
      { body: {} },
    ),
    404,
    'PERSONAL_ASSET_NOT_FOUND',
  )
  assertError(
    await requestPersonal(
      ctx,
      outsider.account.cookie,
      owner.workspaceId,
      `/entries/${ownerEntryId}/read-grants`,
      { body: { purpose: 'preview' } },
    ),
    403,
    'WORKBENCH_FORBIDDEN',
  )
  await grantEntitlement(ctx, owner.account.cookie, owner.workspaceId, 'cy')
  const wrongWorkbench = await requestPersonal(ctx, owner.account.cookie, owner.workspaceId, '', {
    method: 'GET',
    workbench: 'cy',
  })
  assertError(wrongWorkbench, 403, 'PERSONAL_ASSETS_WORKBENCH_FORBIDDEN')
  const wrongWrite = await requestPersonal(ctx, owner.account.cookie, owner.workspaceId, '/entries', {
    body: { kind: 'text', title: 'x', content: 'y' },
    workbench: 'cy',
  })
  assertError(wrongWrite, 403, 'PERSONAL_ASSETS_WORKBENCH_FORBIDDEN')
  const anonymous = await ctx.client.request(personalPath(owner.workspaceId))
  assert.equal(anonymous.status, 401)
  const ownerAfter = await listPersonal(ctx, owner.account.cookie, owner.workspaceId)
  assert.deepEqual(ownerAfter.receipt, ownerReceipt)
  assert.equal(ownerAfter.entries.length, ownerEntries.length)
}

export async function runIsolationScenario(
  ctx: FlowContext,
  owner: IcWorkspace,
  ownerEntries: PersonalAssetEntryView[],
  ownerReceipt: PersonalAssetReceipt,
): Promise<void> {
  await assertViewerIsolation(ctx, owner, ownerEntries)
  await assertOutsiderIsolation(ctx, owner, ownerEntries, ownerReceipt)
}

export async function runFormatUnsupportedScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const before = await listPersonal(ctx, cookie, workspaceId)
  platform.failNext('upload', {
    status: 415,
    code: 'CONTENT_TYPE_NOT_ALLOWED',
    message: '不支持的素材格式',
  })
  const unsupported = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: {
      kind: 'video',
      title: '不支持格式视频',
      fileName: 'clip.xyz',
      contentType: 'application/x-synthetic-video',
      contentBase64: Buffer.concat([
        Buffer.from('synthetic-unsupported-format-'),
        Buffer.alloc(256, 0x41),
      ]).toString('base64'),
    },
  })
  assertError(unsupported, 415, 'PERSONAL_ASSET_FORMAT_UNSUPPORTED')
  assert.deepEqual(unsupported.body, {
    code: 'PERSONAL_ASSET_FORMAT_UNSUPPORTED',
    message: '素材格式不受支持，请更换文件后重试',
  })
  const afterRejected = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(afterRejected.entries.length, before.entries.length)
  assert.deepEqual(afterRejected.receipt, before.receipt)

  const webm = sharedVideoPackage().videoBytes
  const accepted = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: {
      kind: 'video',
      title: 'WebM 正常上传',
      fileName: 'clip.webm',
      contentType: 'video/webm',
      contentBase64: webm.toString('base64'),
    },
  })
  assert.equal(accepted.status, 201, accepted.text)
  const created = accepted.body as { entry: PersonalAssetEntryView }
  assert.equal(created.entry.kind, 'video')
  assert.equal(created.entry.file?.fileName, 'clip.webm')
  assert.equal(created.entry.file?.contentType, 'video/webm')
  assert.equal(created.entry.file?.sha256, sha256Hex(webm))
  const versionId = created.entry.assetVersionId
  assert.ok(versionId)
  assert.equal(platform.version(versionId)?.contentType, 'video/webm')
}

export async function runOutboxRetryScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const before = await listPersonal(ctx, cookie, workspaceId)
  const videos = before.entries.filter((entry) => entry.kind === 'video')
  assert.equal(videos.length, 2)
  const [deleted, sibling] = videos
  const versionId = deleted!.assetVersionId!
  platform.failNext('release')
  const deletedResponse = await requestPersonal(ctx, cookie, workspaceId, `/entries/${deleted!.id}/delete`, {
    body: {},
  })
  assert.equal(deletedResponse.status, 200, deletedResponse.text)
  const body = deletedResponse.body as { outbox: { drained: number; pending: number } }
  assert.equal(body.outbox.pending, 1)
  assert.equal(platform.isHeld(versionId, `personal-entry:${deleted!.id}`), true)
  const reconciled = await requestPersonal(ctx, cookie, workspaceId, '/reconcile', { body: {} })
  assert.equal(reconciled.status, 200)
  const reconciledBody = reconciled.body as { outbox: { drained: number; pending: number } }
  assert.deepEqual(reconciledBody.outbox, { drained: 1, pending: 0 })
  assert.equal(platform.isHeld(versionId, `personal-entry:${deleted!.id}`), false)
  assert.equal(platform.isHeld(versionId, `personal-entry:${sibling!.id}`), true)
  const again = await requestPersonal(ctx, cookie, workspaceId, '/reconcile', { body: {} })
  assert.deepEqual((again.body as { outbox: { drained: number; pending: number } }).outbox, {
    drained: 0,
    pending: 0,
  })
  const bytes = await fetchReadGrant(ctx, cookie, workspaceId, sibling!.id, 'transfer')
  assert.equal(bytes.status, 200)
  assert.equal(sha256Hex(bytes.bytes), sharedVideoPackage().videoSha)
  const after = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(after.entries.length, 3)
}
