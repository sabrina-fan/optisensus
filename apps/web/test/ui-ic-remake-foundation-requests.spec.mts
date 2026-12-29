import { mkdir } from 'node:fs/promises'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { generateSyntheticMultiShotMp4 } from '../../api/test/support/remake-plan-media-fixtures.mts'
import { resolveTools } from '../../api/src/render/engine-support.ts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startRemakeServices } from './support/ic-015-remake-services.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  updateMemberRole,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
import { budgetEntitlementId } from './support/model-budget-web-api.mts'

const phase = process.env.REMAKE_EVIDENCE_PHASE === 'before' ? 'before' : 'after'
const evidenceDir = resolve(root, '.cache/ic-remake-foundation-1229', phase)
type RemakeServices = Awaited<ReturnType<typeof startRemakeServices>>
let services: RemakeServices
let multiShotBytes: Buffer
type OwnerFixture = {
  account: SessionAccount
  workspaceId: string
  projects: { id: string; name: string }[]
}

function foundation() {
  return { services, multiShotBytes }
}

async function startHarness(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-ic-remake-foundation-'))
  try {
    const tools = resolveTools(undefined)
    generateSyntheticMultiShotMp4(tools.ffmpegPath, join(dir, 'multi.mp4'))
    multiShotBytes = readFileSync(join(dir, 'multi.mp4'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  await mkdir(resolve(evidenceDir, test.info().project.name), { recursive: true })
  services = await startRemakeServices()
}

async function stopHarness(): Promise<void> {
  await services?.close()
}

async function makeOwner(label: string, projectNames: string[] = ['复刻项目']): Promise<OwnerFixture> {
  const email = `ui-ic-remake-${label}@example.test`
  const account = await createSessionAccount(services.apiBase, email, `复刻边界 ${label}`)
  const workspaceId = await createWorkspace(services.apiBase, email, `复刻空间 ${label}`)
  await grantEntitlement(services.apiBase, account.cookie, workspaceId, 'ic')
  const projects: { id: string; name: string }[] = []
  for (const name of projectNames) {
    projects.push(await createProject(services.apiBase, account.cookie, workspaceId, 'ic', name))
  }
  return { account, workspaceId, projects }
}

async function blockFoundationExternal(page: Page, blocked: string[]): Promise<void> {
  await blockExternal(page, services.webBase, blocked, [services.proxyUrl, services.assets.url])
}

async function loginOwner(page: Page, owner: OwnerFixture): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(owner.account.email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openRemake(page: Page, owner: OwnerFixture, expectedWrite = true): Promise<void> {
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  const workbench = page.getByTestId('remake-workbench')
  await expect(workbench).toBeVisible()
  await expect(workbench).toHaveAttribute('data-workspace-id', owner.workspaceId)
  await expect(workbench).toHaveAttribute('data-can-write', String(expectedWrite))
  await expect(page.getByTestId('remake-project-select')).toHaveValue(owner.projects[0]!.id)
}

async function configureFrameBudget(owner: OwnerFixture): Promise<void> {
  const base = `/v1/workbench/workspaces/${owner.workspaceId}/workbenches/ic/usage`
  const entitlementId = await budgetEntitlementId(
    services.apiBase,
    owner.account.cookie,
    owner.workspaceId,
    'ic',
  )
  const terms = [
    { unit: 'provider_fee_micros', estimateAmount: 300 },
    { unit: 'compute_ms', estimateAmount: 1000 },
  ]
  for (const { unit } of terms) {
    const budget = await permissionApiRequest(services.apiBase, `${base}/budgets`, {
      method: 'PUT',
      cookie: owner.account.cookie,
      body: {
        entitlementId,
        userId: owner.account.userId,
        model: 'frame-model-v1',
        unit,
        limitAmount: 1_000_000,
      },
    })
    expect(budget.status).toBe(200)
  }
  const rule = await permissionApiRequest(services.apiBase, `${base}/pricing-rules`, {
    method: 'POST',
    cookie: owner.account.cookie,
    body: {
      entitlementId,
      taskKind: 'remake_frame',
      operation: 'media.frame',
      model: 'frame-model-v1',
      terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
    },
  })
  expect(rule.status).toBe(201)
}

async function importReference(page: Page, input: { name?: string; bytes?: Buffer } = {}): Promise<string> {
  await page.getByTestId('remake-file-input').setInputFiles({
    name: input.name ?? '三镜参考片.mp4',
    mimeType: 'video/mp4',
    buffer: input.bytes ?? multiShotBytes,
  })
  await page.getByTestId('remake-import-button').click()
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'success', {
    timeout: 45_000,
  })
  const detail = page.getByTestId('remake-reference-detail')
  await expect(detail).toBeVisible()
  return (await detail.getAttribute('data-reference-id')) ?? ''
}

async function createReplicaPlan(page: Page): Promise<number> {
  await page.getByTestId('replica-create-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('replica-shot-item').first()).toBeVisible()
  return Number((await page.getByTestId('remake-replica-panel').getAttribute('data-version')) ?? '0')
}

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(resolve(evidenceDir, test.info().project.name), { recursive: true })
  await page.screenshot({ path: resolve(evidenceDir, test.info().project.name, name), fullPage: true })
}

function apiPlanPath(workspaceId: string, projectId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/remake-plans`
}

async function updateOwnerRole(owner: OwnerFixture, role: 'viewer'): Promise<void> {
  await updateMemberRole(
    services.apiBase,
    owner.account.cookie,
    owner.workspaceId,
    owner.account.userId,
    role,
  )
}

test.beforeAll(startHarness)
test.afterAll(stopHarness)

test('失败回执重试复用幂等请求键且不重复创建复刻计划', async ({ page }) => {
  const { services } = foundation()
  const owner = await makeOwner('idempotency')
  const projectId = owner.projects[0]!.id
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  const referenceId = await importReference(page)
  const requestKeys: string[] = []
  let dropFirstReceipt = true
  await page.route('**/remake-plans', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.continue()
    const body = request.postDataJSON() as { requestKey?: string }
    requestKeys.push(body.requestKey ?? '')
    if (dropFirstReceipt) {
      dropFirstReceipt = false
      await route.fetch()
      await route.abort('failed')
      return
    }
    await route.continue()
  })
  await page.getByTestId('replica-create-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'error', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-code', 'REMAKE_NETWORK_ERROR')
  expect(requestKeys).toHaveLength(1)
  await page.getByTestId('replica-create-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 60_000,
  })
  expect(requestKeys).toHaveLength(2)
  expect(requestKeys[1], '丢回执后的重试必须复用同一幂等键').toBe(requestKeys[0])
  const listed = await permissionApiRequest(
    services.apiBase,
    `${apiPlanPath(owner.workspaceId, projectId)}?referenceId=${encodeURIComponent(referenceId)}`,
    { cookie: owner.account.cookie },
  )
  expect(listed.status).toBe(200)
  expect(listed.body.plans).toHaveLength(1)
  await screenshot(page, '01-idempotent-retry.png')
  await page.unroute('**/remake-plans')
  expect(blocked).toEqual([])
})

test('取帧失败回执重试复用幂等请求键且只生成一条取帧记录', async ({ page }) => {
  const { services } = foundation()
  const owner = await makeOwner('frame-idempotency')
  await configureFrameBudget(owner)
  const projectId = owner.projects[0]!.id
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  const referenceId = await importReference(page)
  const requestKeys: string[] = []
  let dropFirstReceipt = true
  await page.route('**/frames', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.continue()
    const body = request.postDataJSON() as { requestKey?: string }
    requestKeys.push(body.requestKey ?? '')
    if (dropFirstReceipt) {
      dropFirstReceipt = false
      await route.fetch()
      await route.abort('failed')
      return
    }
    await route.continue()
  })
  await page.getByTestId('remake-time-input').fill('0.5')
  await page.getByTestId('remake-extract-button').click()
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-state', 'error', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-code', 'REMAKE_NETWORK_ERROR')
  expect(requestKeys).toHaveLength(1)
  await page.getByTestId('remake-extract-button').click()
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30_000,
  })
  expect(requestKeys).toHaveLength(2)
  expect(requestKeys[1], '取帧丢回执后的重试必须复用同一幂等键').toBe(requestKeys[0])
  const listed = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${owner.workspaceId}/workbenches/ic/projects/${projectId}/remake-references/${referenceId}/frames`,
    { cookie: owner.account.cookie },
  )
  expect(listed.status).toBe(200)
  expect(listed.body.frames).toHaveLength(1)
  await screenshot(page, '05-frame-idempotent-retry.png')
  await page.unroute('**/frames')
  expect(blocked).toEqual([])
})

test('项目权限读取失败时收紧为只读，不信任旧的可写状态', async ({ page }) => {
  const { services } = foundation()
  const owner = await makeOwner('projects-denied')
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await page.route('**/projects', async (route) => {
    const url = new URL(route.request().url())
    if (
      route.request().method() === 'GET' &&
      url.pathname.endsWith(`/workspaces/${owner.workspaceId}/workbenches/ic/projects`)
    ) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'error', code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' }),
      })
      return
    }
    await route.continue()
  })
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('remake-projects-error')).toBeVisible()
  await expect(page.getByTestId('remake-workbench')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('remake-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('remake-file-input')).toBeDisabled()
  await expect(page.getByTestId('remake-import-button')).toBeDisabled()
  await page.unroute('**/projects')
  expect(blocked).toEqual([])
})

test('服务端撤权后的写回执立即锁定入口且重复点击不再发请求', async ({ page }) => {
  const owner = await makeOwner('revoked')
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  await page.getByTestId('remake-file-input').setInputFiles({
    name: '撤权后禁止上传.mp4',
    mimeType: 'video/mp4',
    buffer: foundation().multiShotBytes,
  })
  let uploadPosts = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/assets/uploads')) {
      uploadPosts += 1
    }
  })
  await updateOwnerRole(owner, 'viewer')
  await page.getByTestId('remake-import-button').click()
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'error', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-code', 'ROLE_FORBIDDEN')
  await expect(page.getByTestId('remake-workbench')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('remake-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('remake-import-button')).toBeDisabled()
  await expect(page.getByTestId('remake-file-input')).toBeDisabled()
  expect(uploadPosts).toBe(1)
  await page.getByTestId('remake-import-button').evaluate((button) => (button as HTMLButtonElement).click())
  await page.waitForTimeout(250)
  expect(uploadPosts, '撤权后重复点击不得继续产生上传').toBe(1)
  await screenshot(page, '03-revoked-readonly.png')
  expect(blocked).toEqual([])
})

test('服务端撤权后清除未保存逐镜草稿并阻止后续保存请求', async ({ page }) => {
  const owner = await makeOwner('revoked-draft')
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  await importReference(page)
  await createReplicaPlan(page)
  const planId = await page.getByTestId('remake-replica-panel').getAttribute('data-plan-id')
  expect(planId).not.toBe('')
  const camera = page.getByTestId('replica-shot-camera-0')
  const savedCamera = await camera.inputValue()
  const draftCamera = savedCamera === 'push' ? 'fixed' : 'push'
  await camera.selectOption(draftCamera)
  await expect(camera).toHaveValue(draftCamera)
  let planPatches = 0
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() === 'PATCH' && url.pathname.endsWith(`/remake-plans/${planId}`)) planPatches += 1
  })
  await updateOwnerRole(owner, 'viewer')
  await page.getByTestId('replica-shot-save-0').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'error', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-code', 'ROLE_FORBIDDEN')
  await expect(page.getByTestId('remake-workbench')).toHaveAttribute('data-can-write', 'false')
  await expect(camera, '撤权后不得继续显示未保存草稿').toHaveValue(savedCamera)
  await expect(page.getByTestId('replica-shot-save-0')).toBeDisabled()
  await page.getByTestId('replica-shot-save-0').evaluate((button) => (button as HTMLButtonElement).click())
  await page.waitForTimeout(250)
  expect(planPatches).toBe(1)
  await screenshot(page, '06-revoked-draft-cleared.png')
  expect(blocked).toEqual([])
})
