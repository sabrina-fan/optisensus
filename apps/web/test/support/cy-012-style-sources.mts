import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { bundleItem, pixel, type bundleFixture } from '../../../api/test/support/bundle-fixtures.mts'
import type { StudioWebServices } from './cy-011-book-studio-flow.mts'
import { blockExternal } from './identity-web-support.mts'
import { authorized, unauthorized } from './gallery-web-api.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
  revokeEntitlement,
} from './permissions-web-api.mts'

type Files = ReturnType<typeof bundleFixture>
export const sharedKey = 'OPUS-with-source'

export function sharedStyles(files: Files) {
  const source = files.asset(pixel, 'source')
  function style(key: string) {
    return {
      ...bundleItem(key, [source]),
      sources: [source.sha256],
      kind: 'cy-style',
      title: key === sharedKey ? '随包分格漫画' : '未授权分格漫画',
      payload: {
        kind: 'style',
        library: 'opus',
        family: '漫画',
        note: '合成故事分格',
        attachments: { source: [source.sha256] },
      },
    }
  }
  return [style(sharedKey), { ...style('OPUS-denied'), visibility: 'hold', reason: 'rights' }]
}

export async function seedStyleTemplates(page: Page, services: StudioWebServices) {
  const { apiBase, workspaceId } = services
  const session = (await page.context().cookies(services.webBase)).find(
    (c) => c.name === 'better-auth.session_token',
  )
  assert.ok(session)
  const cookie = session.name + '=' + session.value
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy'
  const save = async (body: object) => {
    const result = await permissionApiRequest(apiBase, base + '/gallery/templates', {
      method: 'POST',
      cookie,
      body,
    })
    expect(result.status).toBe(201)
    expect(result.body.template).toMatchObject({ templateId: expect.any(String) })
    return result.body.template
  }
  const local = await save({
    name: '自建漫画故事',
    style: { name: '自建漫画故事', library: 'opus', kind: 'style', family: '漫画', note: '本地合成插画' },
    cover: { source: 'source', label: '合成封面' },
    authorization: authorized('synthetic-local'),
  })
  expect(local).toMatchObject({ authorization: { status: 'authorized', licenseId: 'synthetic-local' } })
  const denied = await save({
    name: '未授权本地漫画',
    style: { name: '未授权本地漫画', library: 'opus', kind: 'style', family: '漫画', note: '未授权插画' },
    cover: { source: 'source', label: '合成封面' },
    authorization: unauthorized(),
  })
  expect(denied).toMatchObject({ authorization: { status: 'unauthorized' } })
  // 另存随包模板后，目录仍只能按原来源列一次。
  const bundles = await permissionApiRequest(apiBase, base + '/bundles', { cookie })
  expect(bundles.status).toBe(200)
  const items = bundles.body.items
  assert.ok(Array.isArray(items))
  const shared: unknown = items.find(
    (item: unknown) => item && typeof item === 'object' && 'key' in item && item.key === sharedKey,
  )
  assert.ok(shared && typeof shared === 'object' && 'id' in shared && typeof shared.id === 'string')
  const saved = await save({ bundleId: shared.id })
  expect(saved).toMatchObject({ authorization: { status: 'authorized', licenseId: shared.id } })
  return { cookie, base, apiBase, workspaceId, allowedOrigins: services.allowedOrigins }
}

type Owner = Awaited<ReturnType<typeof seedStyleTemplates>>

export async function draftAccess(page: Page, owner: Owner) {
  const { apiBase, base, cookie } = owner
  const catalog = await permissionApiRequest(apiBase, base + '/books', { cookie })
  expect(catalog.status).toBe(200)
  const books = catalog.body.books
  assert.ok(Array.isArray(books) && books.length === 1)
  const book: unknown = books[0]
  assert.ok(book && typeof book === 'object' && 'id' in book && typeof book.id === 'string')
  const draftId = await page.getByTestId('book-studio-draft').getAttribute('data-draft-id')
  assert.ok(draftId)
  const bookPath = base + '/books/' + book.id
  const createPath = bookPath + '/drafts/' + draftId + '/creation'
  function plan(key: string, actor = cookie) {
    return permissionApiRequest(apiBase, createPath + '/plan', {
      method: 'POST',
      cookie: actor,
      body: { mode: 'pick', styleIds: [key] },
    })
  }
  async function reject(key: string) {
    const result = await plan(key)
    expect(result.status).toBe(400)
    expect(result.body.code).toBe('BOOK_CREATION_STYLE_INVALID')
  }
  return { ...owner, createPath, bookPath, plan, reject }
}

type Access = Awaited<ReturnType<typeof draftAccess>>

export async function checkViewer(page: Page, access: Access) {
  const { apiBase, workspaceId, cookie, createPath } = access
  const viewer = await createSessionAccount(apiBase, 'cy012-style-viewer@example.test', '图书只读成员')
  const invitation = await inviteMember(apiBase, cookie, workspaceId, viewer.email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitation)
  const preview = await access.plan(sharedKey, viewer.cookie)
  expect(preview.status).toBe(200)
  expect(preview.body.plan).toMatchObject({ styleId: sharedKey, layoutName: '漫画分镜' })
  const denied = await permissionApiRequest(apiBase, createPath, {
    method: 'POST',
    cookie: viewer.cookie,
    body: { mode: 'pick', styleIds: [sharedKey] },
  })
  expect(denied.status).toBe(403)
  expect(denied.body.code).toBe('ROLE_FORBIDDEN')
  const tab = await page.context().browser()?.newPage()
  assert.ok(tab)
  try {
    const blocked: string[] = []
    await blockExternal(tab, new URL(page.url()).origin, blocked, access.allowedOrigins)
    const split = viewer.cookie.indexOf('=')
    await tab.context().addCookies([
      {
        name: viewer.cookie.slice(0, split),
        value: viewer.cookie.slice(split + 1),
        url: new URL(page.url()).origin,
      },
    ])
    await tab.goto(page.url())
    await expect(tab.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'false')
    await expect(tab.getByTestId('creation-submit')).toBeDisabled()
    await expect(
      tab.getByTestId('book-studio-export-creation').filter({ hasText: '随包分格漫画' }),
    ).toHaveCount(1)
    await tab.getByTestId('creation-submit').screenshot({ path: '.cache/cy-012-style/viewer.png' })
    expect(blocked.map((url) => new URL(url).origin)).toEqual([])
  } finally {
    await tab.close()
  }
}

export async function checkRevoked(page: Page, access: Access) {
  const { apiBase, workspaceId, cookie, bookPath } = access
  await revokeEntitlement(apiBase, cookie, workspaceId, 'cy')
  expect((await permissionApiRequest(apiBase, bookPath + '/creation', { cookie })).status).toBe(403)
  expect((await access.plan(sharedKey)).status).toBe(403)
  await page.reload()
  await expect(page.getByTestId('book-studio-workspace')).toHaveCount(0)
}
