import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  inviteMember,
} from './permissions-http-flow.mts'
import { libraryPath, libraryRequest } from './library-http-client.mts'
import {
  actorOf,
  assertFailure,
  cancelLibrary,
  commitLibrary,
  compareLibrary,
  createLibraryFixture,
  createSecondProject,
  deleteLibrary,
  listLibrary,
  prepareLibrary,
  prepareLibraryOk,
  uploadLibrary,
  uploadNewVideo,
  type LibraryActor,
  type LibraryFixture,
} from './library-http-fixtures.mts'
import { makeMp4 } from './library-media-fixtures.mts'

const BOOK_ACCESS = 'aaaaaaaaaaaaaaaa'

async function verifyUnauthenticated(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  itemId: string,
): Promise<void> {
  const forbidden = [fixture.group.namespace, fixture.project.id, fixture.project.name]
  const requests = [
    ctx.client.request(libraryPath(fixture.target, '/items')),
    ctx.client.request(libraryPath(fixture.target, '/items'), {
      method: 'POST',
      rawBody: makeMp4(),
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Library-Path': encodeURIComponent('翻书/匿名.mp4'),
        'X-Library-Category': 'flip',
        'X-Library-Purpose': 'footage',
      },
    }),
    ctx.client.request(libraryPath(fixture.target, `/items/${itemId}`), { method: 'DELETE' }),
    ctx.client.request(libraryPath(fixture.target, '/selection/compare'), {
      method: 'POST',
      body: { files: [] },
    }),
    ctx.client.request(libraryPath(fixture.target, '/selection/prepare'), {
      method: 'POST',
      body: { bookId: BOOK_ACCESS, fps: 30, scenes: [] },
    }),
  ]
  for (const response of await Promise.all(requests)) {
    assert.equal(response.status, 401)
    for (const text of forbidden) assert.ok(!response.text.includes(text), `未登录响应不得泄露 ${text}`)
  }
}

async function verifyOutsiderDenied(ctx: PermissionContext, fixture: LibraryFixture): Promise<void> {
  const outsider = await createActiveAccount(
    ctx,
    `cy002-outsider-${fixture.project.id}@example.test`,
    'CY002 外部',
  )
  const forbidden = [fixture.group.namespace, fixture.project.id, fixture.project.name]
  const list = await ctx.client.request(libraryPath(fixture.target, '/items'), {
    cookie: outsider.cookie,
  })
  assertFailure(list, { status: 403, code: 'WORKBENCH_FORBIDDEN', forbiddenTexts: forbidden })
  const upload = await uploadLibrary(
    ctx,
    { target: fixture.target, cookie: outsider.cookie },
    {
      bytes: makeMp4({ tag: 'Outsider' }),
      relativePath: '翻书/外部.mp4',
      category: 'flip',
    },
  )
  assertFailure(upload, { status: 403, code: 'WORKBENCH_FORBIDDEN', forbiddenTexts: forbidden })
  const outsiderWorkspace = await createWorkspace(ctx, 'CY002 外部空间', outsider.email)
  assert.ok(outsiderWorkspace.length > 0)
}

async function verifyWrongWorkbench(ctx: PermissionContext, fixture: LibraryFixture): Promise<void> {
  for (const workbench of ['ic', 'jm']) {
    const target = { ...fixture.target, workbench }
    const response = await ctx.client.request(libraryPath(target, '/items'), {
      cookie: fixture.group.account.cookie,
    })
    assertFailure(response, {
      status: 403,
      code: 'WORKBENCH_FORBIDDEN',
      forbiddenTexts: [fixture.group.namespace, fixture.project.id],
    })
  }
}

async function verifyProjectAndWorkspaceIsolation(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  itemId: string,
): Promise<void> {
  const second = await createSecondProject(ctx, fixture, '第二项目')
  assert.deepEqual(await listLibrary(ctx, second), [])
  const secondItem = await uploadNewVideo(ctx, second, {
    bytes: makeMp4({ tag: 'SecondProject' }),
    relativePath: '翻书/第二项目.mp4',
    category: 'flip',
  })
  const deleteForeign = await deleteLibrary(ctx, second, itemId)
  assertFailure(deleteForeign, { status: 404, code: 'LIBRARY_ITEM_NOT_FOUND' })
  const firstItems = await listLibrary(ctx, actorOf(fixture))
  assert.ok(firstItems.some((item) => item.id === itemId))
  assert.ok(!firstItems.some((item) => item.id === secondItem.id))
  const firstSelection = await prepareLibrary(ctx, actorOf(fixture), {
    bookId: BOOK_ACCESS,
    fps: 30,
    scenes: [{ kind: 'book', text: '翻页', from: 0, to: 30 }],
  })
  assert.equal(firstSelection.status, 201)
  await cancelLibrary(ctx, actorOf(fixture), (firstSelection.body as { job: { id: string } }).job.id)
  const other = await createLibraryFixture(ctx, 'access-other')
  const foreignTarget = { ...fixture.target, projectId: other.project.id }
  const foreign = await ctx.client.request(libraryPath(foreignTarget, '/items'), {
    cookie: fixture.group.account.cookie,
  })
  assertFailure(foreign, {
    status: 403,
    code: 'PROJECT_FORBIDDEN',
    forbiddenTexts: [fixture.group.namespace, fixture.project.id, fixture.project.name],
  })
}

async function verifyViewerReadOnly(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  itemId: string,
): Promise<void> {
  const viewer = await createActiveAccount(
    ctx,
    `cy002-viewer-${fixture.project.id}@example.test`,
    'CY002 只读',
  )
  const invitationId = await inviteMember(
    ctx,
    fixture.group.account.cookie,
    fixture.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerActor: LibraryActor = { target: fixture.target, cookie: viewer.cookie }
  const items = await listLibrary(ctx, viewerActor)
  assert.ok(items.some((item) => item.id === itemId))
  await compareLibrary(ctx, viewerActor, [])
  const ownerActor = actorOf(fixture)
  const job = await prepareLibraryOk(ctx, ownerActor, {
    bookId: BOOK_ACCESS,
    fps: 30,
    scenes: [{ kind: 'book', text: '翻页', from: 0, to: 30 }],
  })
  const forbidden = [fixture.group.namespace, fixture.project.id, fixture.project.name]
  const upload = await uploadLibrary(ctx, viewerActor, {
    bytes: makeMp4({ tag: 'ViewerWrite' }),
    relativePath: '翻书/只读.mp4',
    category: 'flip',
  })
  assertFailure(upload, { status: 403, code: 'ROLE_FORBIDDEN', forbiddenTexts: forbidden })
  assertFailure(await deleteLibrary(ctx, viewerActor, itemId), {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  assertFailure(
    await prepareLibrary(ctx, viewerActor, {
      bookId: BOOK_ACCESS,
      fps: 30,
      scenes: [{ kind: 'book', text: '翻页', from: 0, to: 30 }],
    }),
    { status: 403, code: 'ROLE_FORBIDDEN', forbiddenTexts: forbidden },
  )
  assertFailure(await commitLibrary(ctx, viewerActor, job.id), {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  assertFailure(await cancelLibrary(ctx, viewerActor, job.id), {
    status: 403,
    code: 'ROLE_FORBIDDEN',
    forbiddenTexts: forbidden,
  })
  await cancelLibrary(ctx, ownerActor, job.id)
}

async function verifyTamperedAndQueries(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  itemId: string,
): Promise<void> {
  const actor = actorOf(fixture)
  assertFailure(
    await libraryRequest(ctx, actor.target, '/selection/compare', {
      method: 'POST',
      cookie: actor.cookie,
      body: { files: [], role: 'admin' },
    }),
    { status: 400, code: 'INVALID_LIBRARY_INPUT' },
  )
  assertFailure(
    await libraryRequest(ctx, actor.target, '/selection/prepare', {
      method: 'POST',
      cookie: actor.cookie,
      body: { bookId: BOOK_ACCESS, fps: 30, scenes: [], ownerNamespace: 'forged' },
    }),
    { status: 400, code: 'INVALID_LIBRARY_INPUT' },
  )
  assertFailure(
    await libraryRequest(ctx, actor.target, '/selection/jobs/bad%20id%21/commit', {
      method: 'POST',
      cookie: actor.cookie,
      body: {},
    }),
    { status: 400, code: 'INVALID_LIBRARY_INPUT' },
  )
  assertFailure(
    await libraryRequest(ctx, actor.target, `/items?workspaceId=${actor.target.workspaceId}`, {
      cookie: actor.cookie,
    }),
    { status: 400, code: 'INVALID_LIBRARY_INPUT' },
  )
  const filtered = await libraryRequest(ctx, actor.target, '/items?purpose=footage&category=flip', {
    cookie: actor.cookie,
  })
  assert.equal(filtered.status, 200)
  const items = (filtered.body as { items: { id: string }[] }).items
  assert.ok(items.some((item) => item.id === itemId))
  const globalOnly = await libraryRequest(ctx, actor.target, `/items?bookId=${BOOK_ACCESS}`, {
    cookie: actor.cookie,
  })
  assert.equal(globalOnly.status, 200)
  const globalItems = (globalOnly.body as { items: { bookId: string | null }[] }).items
  assert.ok(globalItems.every((item) => item.bookId === null || item.bookId === BOOK_ACCESS))
  assertFailure(await libraryRequest(ctx, actor.target, '/items?purpose=unknown', { cookie: actor.cookie }), {
    status: 400,
    code: 'INVALID_LIBRARY_INPUT',
  })
}

export async function verifyLibraryAccess(ctx: PermissionContext, fixture: LibraryFixture): Promise<void> {
  const actor = actorOf(fixture)
  const item = await uploadNewVideo(ctx, actor, {
    bytes: makeMp4({ tag: 'Access' }),
    relativePath: '翻书/权限.mp4',
    category: 'flip',
    purpose: 'footage',
  })
  await verifyUnauthenticated(ctx, fixture, item.id)
  await verifyOutsiderDenied(ctx, fixture)
  await verifyWrongWorkbench(ctx, fixture)
  await verifyProjectAndWorkspaceIsolation(ctx, fixture, item.id)
  await verifyViewerReadOnly(ctx, fixture, item.id)
  await verifyTamperedAndQueries(ctx, fixture, item.id)
}
