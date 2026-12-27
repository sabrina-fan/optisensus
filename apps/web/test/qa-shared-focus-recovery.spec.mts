import { expect, test } from '@playwright/test'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  permissionApiRequest,
  updateMemberRole,
  grantEntitlement,
  revokeEntitlement,
  removeMember,
} from './support/permissions-web-api.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { submitBody } from '../../api/test/support/mp-005-test-support.mts'
import { taskBody } from '../../api/test/support/jm-http-flow.mts'

let s: NarrationWebServices
const benches = ['ic', 'cy', 'jm'] as const
type Bench = (typeof benches)[number]
function root(b: Bench) {
  return '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/' + b
}
function request(path: string, body?: unknown, cookie = s.ownerCookie) {
  return permissionApiRequest(s.apiBase, path, {
    cookie,
    ...(body === undefined ? {} : { method: 'POST', body }),
  })
}
test.beforeAll(async () => {
  s = await startNarrationWebServices({ batch: 'sharedfocus' })
  for (const b of ['ic', 'cy']) await grantEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, b)
})
test.afterAll(async () => {
  await s?.close()
})

test('JM 恢复确认框停留期间降权，旧确认不能移出回收站，撤权后列表不可读', async ({ page }) => {
  const base = root('jm') + '/projects/' + s.projectId + '/jm/tasks'
  const title = '受保护的合成回收任务'
  const created = await request(base, taskBody({ name: title }))
  expect(created.status, created.text).toBe(201)
  const { id, version } = created.body.task as { id: string; version: number }
  const deleted = await request(base + '/' + id + '/delete', { confirmed: true, expectedVersion: version })
  expect(deleted.status, deleted.text).toBe(200)
  const role = (value: string) =>
    updateMemberRole(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerUserId, value)
  await role('member')
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked)
  await loginBrowserAccount(page, s.webBase, s.viewerEmail)
  await page.goto(
    s.webBase + '/workbench/jm/projects/' + s.projectId + '/narration?workspaceId=' + s.workspaceId,
  )
  await page.getByTestId('narration-trash-toggle').click()
  const entry = page.getByTestId('narration-trash-entry')
  await expect(entry).toContainText(title)
  await entry.getByTestId('narration-trash-restore').click()
  const dialog = page.getByTestId('narration-recycle-confirm')
  await expect(dialog).toHaveAttribute('data-action', 'restore')
  await dialog.screenshot({ path: test.info().outputPath('restore.png') })
  await role('viewer')
  const response = page.waitForResponse((r) => r.url().endsWith('/' + id + '/restore'))
  await dialog.getByTestId('narration-recycle-confirm-submit').click()
  expect((await response).status()).toBe(403)
  expect((await request(base + '/trash')).body.tasks).toMatchObject([{ id, version: version + 1 }])
  await removeMember(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerUserId)
  const old = await request(base + '/trash', undefined, s.viewerCookie)
  expect(old.status).toBe(403)
  expect(old.text).not.toContain(title)
  const restored = await request(base + '/' + id + '/restore', { expectedVersion: version + 1 })
  expect(restored.body.task).toMatchObject({ id, version: version + 2, name: title })
  expect((await request(base + '/trash')).body.tasks).toEqual([])
  expect(blocked).toEqual([])
})

const profileKey = 'shared-recovery'
const model = 'shared-recovery-sync'
const key = 'reopened-account-key'
async function submit(b: Bench) {
  return request(
    root(b) + '/models/invocations',
    submitBody(key, { profileKey, parameters: { prompt: b + ' 合成问句' } }),
  )
}
async function original(b: Bench) {
  await configureWebModelBudget(
    s.apiBase,
    { cookie: s.ownerCookie, userId: s.ownerUserId },
    {
      workspaceId: s.workspaceId,
      workbench: b,
      model,
      operation: 'text.generate',
      terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
    },
  )
  const catalog = await request(root(b) + '/models/capabilities?purpose=text.generate')
  expect(catalog.status).toBe(200)
  expect(catalog.text).toContain(profileKey)
  expect(catalog.text).not.toMatch(/SYNTHETIC_JM_|credentialAlias|apiKey/u)
  const response = await submit(b)
  expect(response.status, response.text).toBe(202)
  return (response.body.invocation as { invocationId: string }).invocationId
}
test('三台共享档案，关闭再开 CY 后旧单不可读，同键不得命中旧单，IC、JM 仍可重放', async () => {
  seedLProfile(s.simulator, s.namespace, { profileKey, modelId: model })
  const ids = { ic: await original('ic'), cy: await original('cy'), jm: await original('jm') }
  expect(new Set(Object.values(ids)).size).toBe(3)
  for (const b of benches) {
    const other = b === 'cy' ? 'ic' : 'cy'
    const wrong = await request(root(b) + '/models/invocations/' + ids[other])
    expect(wrong.status).toBe(404)
    expect(wrong.text).not.toContain(ids[other])
  }
  await revokeEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, 'cy')
  const old = root('cy') + '/models/invocations/' + ids.cy
  expect((await request(old)).status).toBe(403)
  expect((await submit('cy')).status).toBe(403)
  await grantEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, 'cy')
  const hidden = await request(old)
  expect(hidden.status).toBe(404)
  expect(hidden.text).not.toContain(ids.cy)
  for (const b of ['ic', 'jm'] as const) {
    const replay = await submit(b)
    expect(replay.body.invocation).toMatchObject({ invocationId: ids[b] })
  }
  const fresh = await original('cy')
  expect(Object.values(ids)).not.toContain(fresh)
})
