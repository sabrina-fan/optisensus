import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { buildPdfFixture, sixPagePdf } from './book-pdf-fixture.mts'
import {
  booksPath,
  configureBook,
  getBookImage,
  importBook,
  importBookRaw,
  listCatalog,
  openBook,
  openBookOk,
  sha256Hex,
  type BookDetail,
} from './book-http-client.mts'
import {
  assertBookFailure,
  assertHeldSource,
  assertNoBookLeak,
  readGrantRequests,
} from './book-http-assertions.mts'

type WorkspaceFixture = { account: Awaited<ReturnType<typeof createActiveAccount>>; workspaceId: string }

async function workspaceFixture(ctx: PermissionContext, label: string): Promise<WorkspaceFixture> {
  const account = await createActiveAccount(ctx, `cy010-${label}@example.test`, `CY010 ${label}`)
  const workspaceId = await createWorkspace(ctx, `CY-010 ${label} 空间`, account.email)
  return { account, workspaceId }
}

export async function verifyUnauthenticated(
  ctx: PermissionContext,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<void> {
  const requests = [
    ctx.client.request(booksPath(group)),
    openBook(ctx, group, book.id, ''),
    ctx.client.request(booksPath(group, `/${book.id}/cover`)),
    ctx.client.request(booksPath(group, `/${book.id}/pages/1/image`)),
    importBookRaw(ctx, group, { bytes: sixPagePdf(), fileName: 'anon.pdf', cookie: '' }),
  ]
  for (const response of await Promise.all(requests)) {
    assert.equal(response.status, 401)
    assert.ok(!response.text.includes(group.namespace))
    assert.ok(!response.text.includes(group.workspaceId))
  }
}

async function switcher(ctx: PermissionContext): Promise<{
  fixture: WorkspaceFixture
  first: SyntheticGroup
  second: SyntheticGroup
}> {
  const fixture = await workspaceFixture(ctx, 'switch')
  const secondWorkspace = await createWorkspace(ctx, 'CY-010 switch 空间乙', fixture.account.email)
  const firstNs = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'cy')
  const secondNs = await grantEntitlement(ctx, fixture.account.cookie, secondWorkspace, 'cy')
  assert.notEqual(firstNs, secondNs)
  return {
    fixture,
    first: {
      account: fixture.account,
      workspaceId: fixture.workspaceId,
      namespace: firstNs,
      workbench: 'cy',
    },
    second: {
      account: fixture.account,
      workspaceId: secondWorkspace,
      namespace: secondNs,
      workbench: 'cy',
    },
  }
}

export async function verifyCrossWorkspaceDenial(ctx: PermissionContext): Promise<void> {
  const { fixture, first, second } = await switcher(ctx)
  const book = await importBook(ctx, first, sixPagePdf(), 'switch.pdf')
  const forbidden = [book.title, book.id, first.namespace, second.namespace]
  const missing = await ctx.client.request(booksPath(second, '/0000000000000000'), {
    cookie: fixture.account.cookie,
  })
  assertBookFailure(missing, { status: 404, code: 'BOOK_NOT_FOUND', forbiddenTexts: forbidden })
  const stale = await openBook(ctx, second, book.id)
  assertBookFailure(stale, { status: 404, code: 'BOOK_NOT_FOUND', forbiddenTexts: forbidden })
  assert.deepEqual(stale.body, missing.body)
  assert.equal(stale.text, missing.text)
  const staleConfigure = await configureBook(ctx, second, book.id, {
    expectedVersion: 1,
    coverPage: 4,
  })
  assertBookFailure(staleConfigure, {
    status: 404,
    code: 'BOOK_NOT_FOUND',
    forbiddenTexts: forbidden,
  })
  const staleCover = await getBookImage(ctx, second, book.id, { kind: 'cover' })
  assertBookFailure(staleCover, { status: 404, code: 'BOOK_NOT_FOUND', forbiddenTexts: forbidden })
  const stalePage = await getBookImage(ctx, second, book.id, { kind: 'page', page: 1 })
  assertBookFailure(stalePage, { status: 404, code: 'BOOK_NOT_FOUND', forbiddenTexts: forbidden })
  const outsider = await workspaceFixture(ctx, 'outsider')
  const denied = await ctx.client.request(booksPath(first), { cookie: outsider.account.cookie })
  assertBookFailure(denied, { status: 403, code: 'WORKBENCH_FORBIDDEN', forbiddenTexts: forbidden })
  assert.equal((await openBookOk(ctx, first, book.id)).id, book.id)
}

export async function verifyWorkbenchAndEntitlementDenial(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const fixture = await workspaceFixture(ctx, 'multi')
  const cyNs = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'cy')
  const icNs = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'ic')
  const jmNs = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'jm')
  const cy: SyntheticGroup = {
    account: fixture.account,
    workspaceId: fixture.workspaceId,
    namespace: cyNs,
    workbench: 'cy',
  }
  const book = await importBook(ctx, cy, sixPagePdf(), 'multi.pdf')
  const forbidden = [book.title, book.id, cyNs, icNs, jmNs]
  await assertWrongWorkbench(ctx, {
    fixture,
    cy,
    book,
    workbenches: ['ic', 'jm'],
    forbidden,
  })
  const unentitled = await createWorkspace(ctx, 'CY-010 未授权空间', fixture.account.email)
  const noEntitlement = await ctx.client.request(
    `/v1/workbench/workspaces/${unentitled}/workbenches/cy/books`,
    { cookie: fixture.account.cookie },
  )
  assertBookFailure(noEntitlement, {
    status: 403,
    code: 'WORKBENCH_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  await assertNamespaceRotation(ctx, platform, fixture, cy, book)
}

async function assertWrongWorkbench(
  ctx: PermissionContext,
  input: {
    fixture: WorkspaceFixture
    cy: SyntheticGroup
    book: BookDetail
    workbenches: readonly SyntheticGroup['workbench'][]
    forbidden: readonly string[]
  },
): Promise<void> {
  const { fixture, cy, book, workbenches, forbidden } = input
  for (const workbench of workbenches) {
    const target = { workspaceId: fixture.workspaceId, workbench }
    const list = await ctx.client.request(booksPath(target), { cookie: fixture.account.cookie })
    assertBookFailure(list, {
      status: 403,
      code: 'BOOK_WORKBENCH_FORBIDDEN',
      messageIncludes: ['CY 工作台'],
      forbiddenTexts: forbidden,
    })
    const detail = await ctx.client.request(booksPath(target, `/${book.id}`), {
      cookie: fixture.account.cookie,
    })
    assertBookFailure(detail, {
      status: 403,
      code: 'BOOK_WORKBENCH_FORBIDDEN',
      messageIncludes: ['CY 工作台'],
      forbiddenTexts: forbidden,
    })
  }
  assert.equal((await openBookOk(ctx, cy, book.id)).id, book.id)
}

async function assertNamespaceRotation(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: WorkspaceFixture,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<void> {
  const holdsBefore = platform.activeHolds(book.source.versionId)
  const revoked = await ctx.client.request(`/v1/workspaces/${fixture.workspaceId}/entitlements/cy`, {
    method: 'DELETE',
    cookie: fixture.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const closed = await ctx.client.request(booksPath(group), { cookie: fixture.account.cookie })
  assertBookFailure(closed, {
    status: 403,
    code: 'WORKBENCH_FORBIDDEN',
    forbiddenTexts: [book.title, book.id, group.namespace],
  })
  assert.deepEqual(platform.activeHolds(book.source.versionId), holdsBefore)
  const newNamespace = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'cy')
  assert.notEqual(newNamespace, group.namespace)
  const rotated: SyntheticGroup = { ...group, namespace: newNamespace }
  assert.deepEqual((await listCatalog(ctx, rotated)).books, [])
  const missing = await openBook(ctx, rotated, '0000000000000000')
  const stale = await openBook(ctx, rotated, book.id)
  assertBookFailure(stale, {
    status: 404,
    code: 'BOOK_NOT_FOUND',
    forbiddenTexts: [book.title, book.id, group.namespace, newNamespace],
  })
  assert.equal(stale.text, missing.text)
  const staleCover = await getBookImage(ctx, rotated, book.id, { kind: 'cover' })
  assertBookFailure(staleCover, {
    status: 404,
    code: 'BOOK_NOT_FOUND',
    forbiddenTexts: [book.title, book.id, group.namespace],
  })
  await assertFreshBookAfterRotation(ctx, rotated, book.id)
}

async function assertFreshBookAfterRotation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  oldId: string,
): Promise<void> {
  const bytes = buildPdfFixture({ pageCount: 3, title: null, author: null })
  const fresh = await importBook(ctx, group, bytes, '..\\..\\书名.pdf')
  assert.notEqual(fresh.id, oldId)
  assert.equal(fresh.title, '书名')
  assert.equal(fresh.originalName, '书名.pdf')
  assert.equal(fresh.author, '')
  assert.deepEqual(fresh.keywords, ['书名 书'])
  assert.equal(fresh.pageCount, 3)
  assert.equal(fresh.source.sha256, sha256Hex(bytes))
  const catalog = await listCatalog(ctx, group)
  assert.deepEqual(
    catalog.books.map((entry) => entry.id),
    [fresh.id],
  )
}

export async function verifyViewerReadOnly(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
): Promise<void> {
  const book = await importBook(ctx, group, sixPagePdf(), 'viewer.pdf')
  await getBookImage(ctx, group, book.id, { kind: 'page', page: 1 })
  const viewer = await createActiveAccount(ctx, `cy010-viewer-${book.id}@example.test`, 'CY010 只读')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...group, account: viewer }
  const catalog = await listCatalog(ctx, viewerGroup)
  assert.ok(catalog.books.some((entry) => entry.id === book.id))
  assert.equal((await openBookOk(ctx, viewerGroup, book.id)).id, book.id)
  const page = await getBookImage(ctx, viewerGroup, book.id, { kind: 'page', page: 1 })
  assert.equal(page.status, 200)
  assert.ok((page.headers.get('content-type') ?? '').startsWith('image/jpeg'))
  const cover = await getBookImage(ctx, viewerGroup, book.id, { kind: 'cover' })
  assert.equal(cover.status, 200)
  const requests = platform.requests.length
  const grants = readGrantRequests(platform, book.source.versionId)
  await assertViewerWritesDenied(ctx, viewerGroup, book)
  assert.equal(platform.requests.length, requests)
  assert.equal(readGrantRequests(platform, book.source.versionId), grants)
  assert.equal((await openBookOk(ctx, group, book.id)).id, book.id)
  assertHeldSource(platform, book.source)
}

async function assertViewerWritesDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<void> {
  const forbidden = [book.title, book.id, group.namespace, group.account.email]
  const imported = await importBookRaw(ctx, group, {
    bytes: sixPagePdf(),
    fileName: 'forbidden.pdf',
    cookie: group.account.cookie,
  })
  assertBookFailure(imported, {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  const patched = await configureBook(
    ctx,
    group,
    book.id,
    { expectedVersion: 1, coverPage: 3 },
    { cookie: group.account.cookie },
  )
  assertBookFailure(patched, {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  const settings = await configureBook(
    ctx,
    group,
    book.id,
    { expectedVersion: 1, title: '禁止修改' },
    { cookie: group.account.cookie, settingsRoute: true },
  )
  assertBookFailure(settings, {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
}

type TamperWrite = { body: unknown; settings?: boolean }

function tamperWrites(group: SyntheticGroup): TamperWrite[] {
  return [
    { body: { expectedVersion: 1, title: '伪造', ownerNamespace: group.namespace } },
    { body: { expectedVersion: 1, title: '伪造', workspaceId: group.workspaceId } },
    { body: { expectedVersion: 1, title: '伪造', workbench: 'cy' } },
    { body: { expectedVersion: 1, title: '伪造', role: 'owner' } },
    { body: { expectedVersion: 1, title: '伪造', createdByUserId: 'u_fake' } },
    { body: { expectedVersion: 1, title: '伪造', unknownField: true } },
    { body: { title: '缺少版本' } },
    { body: { expectedVersion: 0, title: '零版本' } },
    { body: { expectedVersion: 1, title: '   ' } },
    { body: { expectedVersion: 1, dailyEnabled: 'yes' } },
    { body: { expectedVersion: 1, dailyTime: '24:00' } },
    { body: { expectedVersion: 1, dailyTime: '9:30' } },
    { body: { expectedVersion: 1, keywords: [] } },
    { body: { expectedVersion: 1, keywords: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] } },
    { body: { expectedVersion: 1, coverPage: '1' } },
    { body: { expectedVersion: 1, coverPage: 0 } },
    { body: { expectedVersion: 1, title: '设置越权', ownerNamespace: group.namespace }, settings: true },
  ]
}

async function assertTamperedQueries(
  ctx: PermissionContext,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<void> {
  const secrets = [group.namespace, group.workspaceId, book.title, book.id]
  const queries = [
    `${booksPath(group)}?ownerNamespace=${group.namespace}`,
    `${booksPath(group)}?workspaceId=${group.workspaceId}`,
    `${booksPath(group, `/${book.id}/pages/1/image`)}?workspaceId=${group.workspaceId}`,
    `${booksPath(group, `/${book.id}/pages/1/image`)}?version=abc`,
    `${booksPath(group, `/${book.id}/pages/1/image`)}?orientation=diagonal`,
    `${booksPath(group, `/${book.id}/pages/1/image`)}?rotation=45`,
    `${booksPath(group, `/${book.id}/pages/1/image`)}?version=1&expectedVersion=2`,
    `${booksPath(group, `/${book.id}/cover`)}?role=owner`,
  ]
  for (const path of queries) {
    const response = await ctx.client.request(path, { cookie: group.account.cookie })
    assertBookFailure(response, { status: 400, code: 'INVALID_BOOK_INPUT', forbiddenTexts: secrets })
  }
}

export async function verifyTamperedInputs(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const book = await importBook(ctx, group, sixPagePdf(), 'tamper.pdf')
  await assertTamperedQueries(ctx, group, book)
  const secrets = [group.namespace, group.workspaceId, book.title, book.id, 'u_fake', 'owner']
  for (const write of tamperWrites(group)) {
    const response = await configureBook(
      ctx,
      group,
      book.id,
      write.body as Record<string, unknown>,
      write.settings ? { settingsRoute: true } : {},
    )
    assertBookFailure(response, { status: 400, code: 'INVALID_BOOK_INPUT', forbiddenTexts: secrets })
  }
  const unchanged = await openBookOk(ctx, group, book.id)
  assert.deepEqual(unchanged, book)
  assertNoBookLeak(
    await ctx.client.request(booksPath(group, `/${book.id}`), { cookie: group.account.cookie }),
    group,
  )
}
