import { returnToOverviewAfterLogin, submitLoginForm } from './support/permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  chromiumPathForTests,
  startEditRevisionWebServices,
  type EditRevisionWebServices,
} from './support/cy-007-edit-revision-web-services.mts'

import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import {
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from '../../api/test/support/api-http-test-env.mts'
import { animationContextOf, uploadAnimationImage } from '../../api/test/support/animation-http-flow.mts'
import { createSnapshotFrom } from '../../api/test/support/animation-http-scenarios.mts'
import {
  createEditFixture,
  createLayoutFlow,
  createLayoutProposalFor,
} from '../../api/test/support/edit-approval-http-flow.mts'
import { seedPatchProfiles } from '../../api/test/support/edit-revision-http-flow.mts'
import { createNamedProject } from '../../api/test/support/projects-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  permissionChangedPassword,
  updateMemberRole,
} from '../../api/test/support/permissions-http-flow.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
type Services = Pick<
  EditRevisionWebServices,
  'webBase' | 'workspaceId' | 'projectId' | 'editId' | 'email' | 'password'
>
const prompt = '调整开场标题，保留合成镜头甲'
const generate = '**/patches/generate'

function captureKeys(page: Page) {
  const keys: string[] = []
  page.context().on('request', (r) => {
    if (!r.url().endsWith('/patches/generate')) return
    const body: unknown = r.postDataJSON()
    assert.ok(
      body && typeof body === 'object' && 'idempotencyKey' in body && typeof body.idempotencyKey === 'string',
    )
    keys.push(body.idempotencyKey)
  })
  return keys
}

async function login(page: Page, s: Services, email = s.email) {
  await page.goto(s.webBase + '/login')
  await submitLoginForm(page, email, s.password)
  if (email !== s.email) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}
function url(s: Services) {
  return (
    s.webBase +
    '/workbench/cy/projects/' +
    s.projectId +
    '/revisions?' +
    new URLSearchParams({ workspaceId: s.workspaceId, editId: s.editId })
  )
}
async function open(page: Page, s: Services) {
  await page.goto(url(s))
  await expect(page.getByTestId('rev-active-target')).toContainText('R1')
}
async function submit(page: Page, text = prompt) {
  await page.getByTestId('rev-model-select').selectOption('recipe-patch-default')
  await page.getByTestId('rev-patch-prompt-input').fill(text)
  await page.getByTestId('rev-generate-patch-button').click()
}
async function usage(page: Page, s: Services) {
  const response = await page.request.get(
    s.webBase + '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/usage/summary',
  )
  assert.equal(response.status(), 200)
  const view = (await response.json()) as {
    reservations: { status: string; usageId: string }[]
    counts: { ledgerEntries: number }
  }
  assert.ok(view.reservations.length > 0)
  assert.ok(view.reservations.every((r) => r.usageId))
  return { ids: [...new Set(view.reservations.map((r) => r.usageId))], entries: view.counts.ledgerEntries }
}
async function lostReceipt(page: Page, s: Services) {
  let committed = 0
  await page.route(
    generate,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      committed = response.status()
      await route.abort('failed')
    },
    { times: 1 },
  )
  await submit(page)
  await expect(page.getByTestId('rev-error')).toBeVisible()
  assert.equal(committed, 201)
  const before = await usage(page, s)
  assert.equal(before.ids.length, 1)
  await page.reload()
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(1)
  const id = await page.getByTestId('rev-patch-card').getAttribute('data-patch-id')
  await submit(page)
  await expect(page.getByTestId('rev-notice')).toBeVisible()
  const after = await usage(page, s)
  assert.deepEqual(after, before)
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(1)
  await expect(page.getByTestId('rev-patch-card')).toHaveAttribute('data-patch-id', id!)
  await expect(page.getByTestId('rev-notice')).toContainText('已找回')
  await page.getByTestId('rev-notice').screenshot({ path: '../../.cache/qa48/cyrev-notice.png' })
  await page.getByTestId('rev-patch-panel').screenshot({ path: '../../.cache/qa48/cyrev-refresh.png' })
}

test('CY-007 浏览器回执丢失后刷新不重复预留用量', { timeout: 210000 }, async (t) => {
  const s = await startEditRevisionWebServices()
  t.after(async () => {
    await s.close()
    await rm(s.replacementPngPath, { force: true })
  })
  const browser = await chromium.launch({ executablePath: chromiumPathForTests(), headless: true })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1040 }, serviceWorkers: 'block' })
    const page = await ctx.newPage()
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platformOrigin, s.apiBase])
    await login(page, s)
    await open(page, s)
    await lostReceipt(page, s)
    await pendingEdit(page)
    await retryBeforeCommit(page, s)
    assert.deepEqual(blocked, [])
  } finally {
    await browser.close()
  }
})

async function pendingEdit(page: Page) {
  const started = page.waitForRequest(generate, { timeout: 10000 })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const keys = captureKeys(page)
  await page.route(
    generate,
    async (route) => {
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  const input = page.getByTestId('rev-patch-prompt-input')
  const button = page.getByTestId('rev-generate-patch-button')
  await input.fill('合成手稿甲')
  try {
    await button.dblclick()
    await started
    await expect(button).toBeDisabled()
    await input.fill('合成手稿乙')
    await expect(page.getByTestId('rev-replace-select')).toBeDisabled()
  } finally {
    release()
  }
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(2)
  assert.equal(keys.length, 1)
  await expect(input).toHaveValue('合成手稿乙')
}

async function seed(env: ApiHttpTestEnvironment, webBase: string) {
  const ctx = animationContextOf(env)
  const { target, snapshot, proposalId, template } = await createEditFixture(ctx, 'cyrevbrowser')
  const { group } = target
  const { workspaceId, account } = group
  const first = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const other = { group, project: await createNamedProject(ctx, group, '合成乙项目') }
  const image = await uploadAnimationImage(ctx, other)
  const snap = await createSnapshotFrom(ctx, other, image, template)
  const layout = await createLayoutProposalFor(ctx, other, 'index-board', 'cyrev-other-project')
  const second = await createLayoutFlow(ctx, other, snap.snapshotId, layout)
  const member = await createActiveAccount(ctx, 'cyrev-member@example.test', '合成乙用户')
  const invitation = await inviteMember(ctx, account.cookie, workspaceId, member.email, 'member')
  await acceptInvitation(ctx, member.cookie, invitation)
  seedPatchProfiles(env.modelsSimulator!, group.namespace)
  await configureWebModelBudget(env.base, account, {
    workspaceId,
    workbench: 'cy',
    model: 'vendor-recipe-patch-v1',
    operation: 'recipe.patch',
    alsoFund: [member.userId],
  })
  const s = {
    webBase,
    workspaceId,
    email: account.email,
    password: permissionChangedPassword,
    projectId: target.project.id,
    editId: first.editId,
  }
  return {
    s,
    other: { ...s, projectId: other.project.id, editId: second.editId },
    member,
    account,
    env,
    snapshot,
  }
}
type Fixture = Awaited<ReturnType<typeof seed>>
async function settlement(page: Page, s: Services, count: number) {
  const response = await page.request.get(
    s.webBase + '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/usage/summary',
  )
  assert.equal(response.status(), 200)
  const view = (await response.json()) as {
    reservations: { unit: string; settledAmount: number; status: string; usageId: string }[]
    ledgerEntries: { id: string }[]
  }
  const ids = new Set(view.reservations.map((r) => r.usageId))
  assert.equal(ids.size, count)
  for (const id of ids) {
    assert.match(id, /^usage_/u)
    const lines = view.reservations.filter((r) => r.usageId === id)
    assert.equal(lines.length, 2)
    assert.deepEqual(
      lines.map((r) => r.status),
      ['settled', 'settled'],
    )
    assert.equal(lines.find((r) => r.unit === 'compute_ms')?.settledAmount, 17)
    assert.equal(lines.find((r) => r.unit === 'provider_fee_micros')?.settledAmount, 23)
  }
  return view.ledgerEntries.map((e) => e.id)
}
async function checkSessions(page: Page, fx: Fixture) {
  const { s, other, env } = fx
  await login(page, s)
  await open(page, s)
  const keys = captureKeys(page)
  await page.route(
    generate,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      assert.equal(response.status(), 201)
      await route.abort('failed')
    },
    { times: 1 },
  )
  await submit(page)
  await expect(page.getByTestId('rev-error')).toBeVisible()
  await settlement(page, s, 1)
  const originalId = env.modelsSimulator!.operations[0]!.invocationId
  await assertPrivate(page, 1)
  const next = await page.context().newPage()
  await page.close()
  await open(next, s)
  await expect(next.getByTestId('rev-patch-card')).toHaveCount(1)
  await submit(next, '另一个手稿')
  await expect(next.getByTestId('rev-patch-card')).toHaveCount(2)
  await open(next, other)
  await submit(next)
  await expect(next.getByTestId('rev-patch-card')).toHaveCount(1)
  await open(next, s)
  await changeAccount(next, fx)
  assert.equal(new Set(keys).size, 4)
  const before = await settlement(next, s, 4)
  await submit(next)
  await expect(next.getByTestId('rev-notice')).toBeVisible()
  assert.deepEqual(await settlement(next, s, 4), before)
  assert.equal(keys.length, 4)
  assert.equal(env.modelsSimulator!.operations.filter((op) => op.kind === 'submit').length, 4)
  await expect(next.getByTestId('rev-patch-card')).toHaveCount(3)
  await assertPrivate(next, 0)
  await expect(next.getByTestId('rev-patch-card').first()).toContainText(originalId)
  await checkVersions(next, fx)
  await checkViewer(next, fx)
}

async function checkViewer(next: Page, { env, account, s, member }: Fixture) {
  await updateMemberRole(animationContextOf(env), account.cookie, s.workspaceId, member.userId, 'viewer')
  await next.context().clearCookies()
  await login(next, s, member.email)
  await next.goto(url(s))
  await expect(next.getByTestId('revisions-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(next.getByTestId('rev-patch-prompt-input')).toBeDisabled()
  await expect(next.getByTestId('rev-generate-patch-button')).toBeDisabled()
  await expect(next.getByTestId('rev-replace-select')).toBeDisabled()
  const path =
    s.webBase +
    '/api/workbench/workspaces/' +
    s.workspaceId +
    '/workbenches/cy/projects/' +
    s.projectId +
    '/edits/' +
    s.editId +
    '/patches/generate'
  const denied = await next.request.post(path, { data: { prompt, idempotencyKey: 'viewer-denied' } })
  assert.equal(denied.status(), 403)
  assert.equal(env.modelsSimulator!.operations.filter((op) => op.kind === 'submit').length, 4)
  await next.locator('summary').filter({ hasText: '项目与权限' }).press('Enter')
  await expect(next.getByTestId('revisions-permission')).toBeVisible()
  await next
    .getByTestId('revisions-permission')
    .screenshot({ path: '../../.cache/qa48/cyrev-permission.png' })
}
async function changeAccount(page: Page, { s, member }: Fixture) {
  const tab = await page.context().newPage()
  await page.context().clearCookies()
  await login(tab, s, member.email)
  await submit(page)
  await expect(page.getByTestId('rev-error')).toContainText('账号已切换')
  await open(tab, s)
  await submit(tab)
  await expect(tab.getByTestId('rev-patch-card')).toHaveCount(3)
  await tab.close()
  await page.context().clearCookies()
  await login(page, s)
  await open(page, s)
}
async function assertPrivate(page: Page, pendingCount: number) {
  const attempts = await page.evaluate(() =>
    Object.entries(localStorage).filter(([key]) => key.startsWith('cy007:pending:')),
  )
  assert.equal(attempts.length, pendingCount)
  for (const [key, value] of attempts) {
    assert.match(key, /^cy007:pending:[a-f0-9]{64}$/u)
    assert.match(value, /^cy007-patch-[a-f0-9-]{36}$/u)
  }
  const saved = await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]))
  for (const value of [prompt, '另一个手稿', 'session_token', 'X-Amz-', 'grant=', 'http%3A'])
    assert.equal(saved.includes(value), false)
}
async function checkVersions(page: Page, { snapshot }: Fixture) {
  const card = page.getByTestId('rev-patch-card').first()
  await card.scrollIntoViewIfNeeded()
  await page.getByTestId('rev-patch-panel').screenshot({ path: '../../.cache/qa48/cyrev-recovered.png' })
  await card.getByTestId('rev-patch-apply-button').click()
  await expect(page.getByTestId('rev-active-target')).toContainText('R2')
  await page.getByTestId('rev-undo-reason-input').fill('恢复原合成镜头')
  await page.getByTestId('rev-undo-button').click()
  await expect(page.getByTestId('rev-active-target')).toContainText('R3')
  await page.reload()
  const items = page.getByTestId('rev-revision-item')
  await expect(items).toHaveCount(3)
  for (const revision of [1, 3])
    await expect(page.locator('[data-revision="' + revision + '"]')).toContainText(snapshot.snapshotId)
  await expect(page.locator('[data-revision="2"]')).toContainText('批注修订二版')
  await page.getByTestId('rev-revisions-list').screenshot({ path: '../../.cache/qa48/cyrev-history.png' })
}

test('CY-007 重开重登按用户和工程恢复，审批撤销后版本可追溯', { timeout: 210000 }, async (t) => {
  const port = await freePort()
  const webBase = 'http://127.0.0.1:' + port
  const env = await startApiHttpTestEnvironment({
    batch: 'cyrevsession',
    label: 'CY-007 sessions',
    media: true,
    models: true,
    extraEnv: { OPTISENSUS_PUBLIC_WEB_URL: webBase, OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' },
  })
  t.after(() => env.stop())
  const web = await startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    label: 'CY-007 Web',
    health: () => webBase + '/api/health',
    env: () => ({
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: env.base,
      OPTISENSUS_PUBLIC_WEB_URL: webBase,
    }),
  })
  t.after(() => web.stop())
  const fx = await seed(env, webBase)
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPathForTests() })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1080 }, serviceWorkers: 'block' })
    const page = await ctx.newPage()
    const blocked: string[] = []
    await blockExternal(page, webBase, blocked, [env.platform.url, env.base])
    await checkSessions(page, fx)
    assert.deepEqual(blocked, [])
  } finally {
    await browser.close()
  }
})

async function retryBeforeCommit(page: Page, s: Services) {
  const keys = captureKeys(page)
  await page.route(generate, (route) => route.abort('failed'), { times: 1 })
  await submit(page, '合成断线手稿')
  await expect(page.getByTestId('rev-error')).toBeVisible()
  await open(page, s)
  await submit(page, '合成断线手稿')
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(3)
  assert.equal(keys.length, 2)
  assert.match(keys[0]!, /^cy007-patch-/u)
  assert.equal(keys[0], keys[1])
}
