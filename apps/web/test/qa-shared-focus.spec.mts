import { uploadDraftWebAsset } from './support/drafts-web-api.mts'
import { openDraftItem } from './support/drafts-web-flow.mts'
import { openCyDraftPanel, openIcCanvasTool } from './support/panel-navigation.mts'
import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  acceptInvitation,
  inviteMember,
  updateMemberRole,
  permissionApiRequest,
  removeMember,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { projectApiPath, openArchive, storageCounts } from './support/delivery-web-flow.mts'
import {
  archiveBody,
  deliveryItemSpec,
  type DeliveryArchiveView,
} from '../../api/test/support/delivery-http-flow.mts'

let services: WebServices
let data: WebPermissionData
test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
})
test.afterAll(async () => {
  await services?.close()
  expect(services.blocked).toEqual([])
})
function api(user: SessionAccount, path: string, body?: unknown) {
  return permissionApiRequest(services.apiBase, path, {
    cookie: user.cookie,
    ...(body === undefined ? {} : { method: 'POST', body }),
  })
}
async function join(user: SessionAccount, role: string) {
  const { apiBase } = services
  const id = await inviteMember(apiBase, data.accounts.multi.cookie, data.workspaces.multi, user.email, role)
  await acceptInvitation(apiBase, user.cookie, id)
}
async function leave(user: SessionAccount) {
  await removeMember(services.apiBase, data.accounts.multi.cookie, data.workspaces.multi, user.userId)
}
async function login(page: Page, user: SessionAccount) {
  await blockExternal(page, services.webBase, services.blocked, [new URL(services.assets.url).origin])
  await loginBrowserAccount(page, services.webBase, user.email)
}
async function assertCanvasDenied(page: Page, forbiddenTexts: readonly string[]): Promise<void> {
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  const content = await page.locator('body').innerText()
  for (const text of forbiddenTexts) expect(content).not.toContain(text)
}

function roots() {
  const ws = data.workspaces.multi
  const { multiIc, multiCy, multiJm } = data.projects
  return {
    ic: projectApiPath(ws, 'ic', multiIc.id),
    cy: projectApiPath(ws, 'cy', multiCy.id),
    jm: projectApiPath(ws, 'jm', multiJm.id),
  }
}
async function archive(bench: 'ic' | 'cy' | 'jm') {
  const kind = { ic: 'canvas', cy: 'video', jm: 'final' }[bench]
  const spec = deliveryItemSpec(
    'sample',
    kind,
    bench.charCodeAt(0),
    bench === 'ic' ? 'image/png' : 'video/mp4',
    bench + '-example.' + (bench === 'ic' ? 'png' : 'mp4'),
  )
  const list = roots()[bench] + '/deliveries'
  const res = await api(
    data.accounts.multi,
    list,
    archiveBody([spec], { archiveKey: 'shared-test', archiveDate: '2026-12-20' }),
  )
  expect(res.status, res.text).toBe(201)
  const a = res.body.archive as DeliveryArchiveView
  expect(a.status).toBe('complete')
  const path = list + '/' + a.id
  return {
    id: a.id,
    path,
    list,
    file: spec.fileName,
    bytes: spec.bytes,
    issue: path + '/items/' + a.items[0]!.id + '/download-grants',
  }
}
type Archive = Awaited<ReturnType<typeof archive>>
async function createCanvas(user: SessionAccount, workspaceId: string): Promise<string> {
  const res = await permissionApiRequest(
    services.apiBase,
    '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    { method: 'POST', cookie: user.cookie, body: { name: '共享焦点画布' } },
  )
  expect(res.status, res.text).toBe(201)
  return (res.body.canvas as { id: string }).id
}
async function checkArchives(viewer: SessionAccount, [ic, cy, jm]: [Archive, Archive, Archive]) {
  for (const [current, other] of [
    [ic, cy],
    [cy, jm],
    [jm, ic],
  ] as const) {
    expect((await api(viewer, current.path)).text).toContain(current.file)
    const wrongProject = await api(
      viewer,
      other.path.replace(other.list.split('/projects/')[0]!, current.list.split('/projects/')[0]!),
    )
    expect([403, 404]).toContain(wrongProject.status)
    expect(wrongProject.text).not.toContain(other.file)
    const fake = other.issue.replace(other.list, current.list)
    const denied = await api(viewer, fake, {})
    expect([403, 404]).toContain(denied.status)
    expect(denied.text).not.toContain(other.file)
    const issue = await api(viewer, current.issue, {})
    expect(issue.status).toBe(201)
    const grant = issue.body.grant as { url: string }
    expect(new URL(grant.url).origin).toBe(new URL(services.assets.url).origin)
    const res = await fetch(grant.url, { redirect: 'error' })
    expect(res.status).toBe(200)
    expect(Buffer.from(await res.arrayBuffer())).toEqual(current.bytes)
  }
}
test('三台同权同归档键，跨项目不能下载，移除查看者后原页不能续签', async ({ page }) => {
  const viewer = data.accounts.invitee
  await join(viewer, 'viewer')
  const ic = await archive('ic'),
    cy = await archive('cy'),
    jm = await archive('jm')
  await checkArchives(viewer, [ic, cy, jm])
  const canvasId = await createCanvas(data.accounts.multi, data.workspaces.multi)
  await login(page, viewer)
  await openIcCanvasTool(page, services.webBase, data.workspaces.multi, '交付归档', { canvasId })
  await expect(page.getByTestId('delivery-readonly-note')).toBeVisible()
  const detail = await openArchive(page, ic.id)
  const button = page.getByTestId('delivery-download')
  const download = page.context().waitForEvent('response', {
    predicate: (r) => r.url().startsWith(services.assets.url + '/v1/cos/grants/'),
  })
  await button.click()
  const signed = await download
  expect(signed.status()).toBe(200)
  await detail.screenshot({ path: test.info().outputPath('viewer.png') })
  const count = () => storageCounts(services.assets.requests).readGrants
  const before = count()
  await leave(viewer)
  for (const item of [ic, cy, jm]) {
    const denied = await api(viewer, item.path)
    expect(denied.status).toBe(403)
    expect(denied.text).not.toContain(item.file)
    expect((await api(viewer, item.issue, {})).status).toBe(403)
  }
  await expect
    .poll(async () => (await fetch(signed.url(), { redirect: 'error' })).status, { timeout: 5500 })
    .toBe(403)
  const expired = await fetch(signed.url(), { redirect: 'error' })
  expect(await expired.json()).toMatchObject({ code: 'GRANT_EXPIRED' })
  const renew = page.waitForResponse((r) => r.url().endsWith('/renew'))
  await button.click()
  expect((await renew).status()).toBe(403)
  expect(count()).toBe(before)
  await page.reload()
  await assertCanvasDenied(page, [ic.file, data.projects.multiIc.name])
  await page.screenshot({ path: test.info().outputPath('revoked.png') })
  expect((await api(data.accounts.multi, ic.path)).text).toContain(ic.file)
})

function workspace(bench: 'ic' | 'cy' | 'jm') {
  return '/v1/workbench/workspaces/' + data.workspaces.multi + '/workbenches/' + bench
}
test('两名可写成员同名个人素材隔离，移除后旧导出入口拒绝', async ({ page }) => {
  const { multi: owner, ic: member } = data.accounts
  await join(member, 'member')
  const base = workspace('ic') + '/personal-assets'
  const create = async (user: SessionAccount, content: string) => {
    const result = await api(user, base + '/entries', { kind: 'text', title: '同名卡片', content })
    expect(result.status, result.text).toBe(201)
    return (result.body.entry as { id: string }).id
  }
  const a = await create(owner, '仅所有者可见')
  const b = await create(member, '仅成员可见')
  expect(a).not.toBe(b)
  await login(page, member)
  await openIcCanvasTool(page, services.webBase, data.workspaces.multi, '我的素材')
  const cards = page.getByTestId('personal-asset-item')
  await expect(cards).toHaveCount(1)
  await expect(cards).toHaveAttribute('data-entry-id', b)
  await page.getByTestId('personal-assets-panel').screenshot({ path: test.info().outputPath('personal.png') })
  expect((await api(member, base + '/entries/' + a + '/delete', {})).status).toBe(404)
  expect((await api(member, base)).text).not.toContain('仅所有者可见')
  expect((await api(owner, base)).text).toContain('仅所有者可见')
  for (const wrong of ['cy', 'jm'] as const) {
    const res = await api(member, workspace(wrong) + '/personal-assets')
    expect([400, 403, 404]).toContain(res.status)
    expect(res.text).not.toContain('仅成员可见')
  }
  expect((await api(member, base + '/export', {})).status).toBe(200)
  await leave(member)
  for (const res of [await api(member, base), await api(member, base + '/export', {})]) {
    expect(res.status).toBe(403)
    expect(res.text).not.toContain('仅成员可见')
  }
  await page.reload()
  await assertCanvasDenied(page, ['同名卡片'])
})

test('CY 草稿编辑途中降权，拒绝原页保存和渲染，旧版本在撤权后不可读', async ({ page }) => {
  const { cy: member, multi: owner } = data.accounts
  await join(member, 'member')
  const workspaceId = data.workspaces.multi
  const target = { workspaceId, projectId: data.projects.multiCy.id, workbench: 'cy' }
  const asset = await uploadDraftWebAsset(services, owner.cookie, target, { name: '受控图片', seed: 108 })
  const content = { title: '交叉版本草稿', text: '原版本内容', references: [{ assetId: asset.assetId }] }
  const created = await api(owner, roots().cy + '/drafts', content)
  expect(created.status, created.text).toBe(201)
  const id = (created.body.draft as { draftId: string }).draftId
  const path = roots().cy + '/drafts/' + id
  for (const wrong of [roots().jm, roots().ic]) {
    const res = await api(member, wrong + '/drafts/' + id)
    expect([400, 403, 404]).toContain(res.status)
    expect(res.text).not.toContain(content.text)
  }
  await login(page, member)
  await openCyDraftPanel(page, services.webBase, workspaceId, data.projects.multiCy.id)
  await openDraftItem(page, id)
  await page.getByTestId('draft-edit-text').fill('不得覆盖')
  await updateMemberRole(services.apiBase, owner.cookie, workspaceId, member.userId, 'viewer')
  const pending = page.waitForResponse((r) => r.url().endsWith('/drafts/' + id + '/versions'))
  await page.getByTestId('draft-save-version').click()
  expect((await pending).status()).toBe(403)
  await expect(page.getByTestId('draft-notice')).toHaveAttribute('data-tone', 'error')
  await page.getByTestId('draft-panel').screenshot({ path: test.info().outputPath('stale-draft.png') })
  expect((await api(member, path + '/render-requests', { requestKey: 'blocked-render' })).status).toBe(403)
  const detail = await api(member, path)
  expect(detail.body.draft).toMatchObject({
    currentVersion: 1,
    renderRequests: [],
    versions: [{ text: content.text }],
  })
  await leave(member)
  expect((await api(member, path)).status).toBe(403)
  expect((await api(owner, path)).text).not.toContain('不得覆盖')
})

const kinds = { ic: 'workflow', cy: 'editing-style', jm: 'narration' } as const
test('同名三类模板逐一升级，旧版仍可读，降权后不能再发布，移除后历史不可查', async () => {
  const { jm: member, multi: owner } = data.accounts
  await join(member, 'admin')
  const paths = []
  for (const b of ['ic', 'cy', 'jm'] as const) {
    const base = workspace(b) + '/templates'
    const kind = kinds[b]
    const first = await api(owner, base, { kind, name: '共享名称', snapshot: { label: b + '-one' } })
    expect(first.status, first.text).toBe(201)
    const id = (first.body.template as { templateId: string }).templateId
    const path = base + '/' + id
    const upgrade = (version: number) =>
      permissionApiRequest(services.apiBase, path, {
        method: 'PATCH',
        cookie: member.cookie,
        body: { kind, expectedVersion: version, snapshot: { label: b + '-two' } },
      })
    const next = await upgrade(1)
    expect(next.status, next.text).toBe(200)
    expect((await upgrade(1)).status).toBe(409)
    paths.push({ b, kind, path, upgrade })
  }
  await updateMemberRole(services.apiBase, owner.cookie, data.workspaces.multi, member.userId, 'viewer')
  for (const { b, kind, path, upgrade } of paths) {
    expect((await upgrade(2)).status).toBe(403)
    const read = async (version: number) =>
      (await api(member, path + '?kind=' + kind + '&version=' + version)).body.template
    expect(await read(1)).toMatchObject({ version: 1, snapshot: { label: b + '-one' } })
    expect(await read(2)).toMatchObject({ version: 2, snapshot: { label: b + '-two' } })
  }
  await leave(member)
  for (const { path, kind } of paths) {
    const old = await api(member, path + '?kind=' + kind + '&version=1')
    expect(old.status).toBe(403)
    expect(old.text).not.toContain('-one')
  }
})
