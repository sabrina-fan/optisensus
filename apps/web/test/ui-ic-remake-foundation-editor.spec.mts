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
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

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

function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolvePromise) => {
    release = resolvePromise
  })
  return { promise, release }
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

async function importReference(page: Page): Promise<string> {
  await page.getByTestId('remake-file-input').setInputFiles({
    name: '三镜参考片.mp4',
    mimeType: 'video/mp4',
    buffer: multiShotBytes,
  })
  await page.getByTestId('remake-import-button').click()
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'success', {
    timeout: 45_000,
  })
  const detail = page.getByTestId('remake-reference-detail')
  await expect(detail).toBeVisible()
  return (await detail.getAttribute('data-reference-id')) ?? ''
}

async function createReplicaPlan(page: Page, options: { rapid?: boolean } = {}): Promise<number> {
  if (options.rapid) {
    await page.getByTestId('replica-create-button').evaluate((button) => {
      const element = button as HTMLButtonElement
      element.click()
      element.click()
    })
  } else {
    await page.getByTestId('replica-create-button').click()
  }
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

function planPostPath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/remake-plans`
}

test.beforeAll(startHarness)
test.afterAll(stopHarness)

async function editShotDrafts(page: Page): Promise<void> {
  await page.getByTestId('replica-shot-camera-0').selectOption('push')
  await page.getByTestId('replica-shot-amount-1').fill('77')
}

async function expectDraftBlocksWriteActions(page: Page): Promise<void> {
  await expect(page.getByTestId('replica-preview-button')).toBeDisabled()
  await expect(page.getByTestId('replica-export-button')).toBeDisabled()
  await expect(page.getByTestId('replica-create-button')).toBeDisabled()
  await expect(page.getByTestId('replica-shot-replace-input-0')).toBeDisabled()
  await expect(page.getByTestId('replica-shot-approve-0')).toBeDisabled()
}

async function saveDraftShots(page: Page, writes: string[]): Promise<void> {
  await page.getByTestId('replica-shot-save-0').click()
  await expect(page.getByTestId('replica-version-badge')).toHaveText('v2', { timeout: 30_000 })
  await expect(page.getByTestId('replica-shot-camera-0')).toHaveValue('push')
  await expect(page.getByTestId('replica-shot-amount-1'), '保存第 1 镜不得覆盖第 2 镜草稿').toHaveValue('77')
  await expect(page.getByTestId('replica-preview-button')).toBeDisabled()
  await page.getByTestId('replica-shot-save-1').click()
  await expect(page.getByTestId('replica-version-badge')).toHaveText('v3', { timeout: 30_000 })
  await expect(page.getByTestId('replica-preview-button')).toBeEnabled()
  await expect(page.getByTestId('replica-export-button')).toBeEnabled()
  expect(
    writes.filter((entry) => entry.startsWith('PATCH ')),
    '仅保存两镜产生两个版本更新',
  ).toHaveLength(2)
  expect(
    writes.filter((entry) => entry.startsWith('POST ')),
    '草稿保护期间不得产生运行请求',
  ).toEqual([])
}

async function previewAndExport(page: Page): Promise<void> {
  await page.getByTestId('replica-preview-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('replica-preview-image')).toBeVisible()
  await page.getByTestId('replica-export-button').click()
  await expect(page.locator('[data-testid="replica-run-item"][data-kind="export"]')).toHaveAttribute(
    'data-status',
    'succeeded',
    { timeout: 60_000 },
  )
}

test('逐镜草稿阻止覆盖操作，保存单镜不丢失其他镜头草稿并完成预览导出', async ({ page }) => {
  const owner = await makeOwner('shot-draft')
  const projectId = owner.projects[0]!.id
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  await importReference(page)
  let createPosts = 0
  await page.route('**/remake-plans', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.continue()
    createPosts += 1
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 180))
    await route.continue()
  })
  await createReplicaPlan(page, { rapid: true })
  expect(createPosts, '并发双击只允许发出一次创建请求').toBe(1)
  await page.unroute('**/remake-plans')
  await expect(page.getByTestId('replica-shot-item')).toHaveCount(3)
  const writes: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith(planPostPath(owner.workspaceId, projectId))) {
      writes.push(`${request.method()} ${url.pathname.split('/').at(-1)}`)
    }
  })
  await editShotDrafts(page)
  await expectDraftBlocksWriteActions(page)
  await saveDraftShots(page, writes)
  await previewAndExport(page)
  await screenshot(page, '02-shot-draft-and-export.png')
  expect(blocked).toEqual([])
})

async function prepareCrossProjectState(page: Page, owner: OwnerFixture) {
  const first = owner.projects[0]!
  const second = owner.projects[1]!
  const firstReferenceId = await importReference(page)
  await expect(page.getByTestId('remake-reference-item')).toHaveCount(1)
  await page.getByTestId('remake-file-input').setInputFiles({
    name: '待切换项目.mp4',
    mimeType: 'video/mp4',
    buffer: multiShotBytes,
  })
  await expect(page.locator('#remake-selection')).toHaveText('待切换项目.mp4')
  return { first, second, firstReferenceId }
}

function trackCrossProjectPlans(page: Page, secondId: string, firstReferenceId: string) {
  const crossProjectPlans: string[] = []
  const recordRequests = (request: { url(): string }) => {
    const url = new URL(request.url())
    if (
      url.pathname.endsWith(`/projects/${secondId}/remake-plans`) &&
      url.searchParams.get('referenceId') === firstReferenceId
    ) {
      crossProjectPlans.push(url.toString())
    }
  }
  page.on('request', recordRequests)
  return { crossProjectPlans, stop: () => page.off('request', recordRequests) }
}

async function expectSwitchClearsSelection(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('remake-project-select').selectOption(projectId)
  await expect(page.getByTestId('remake-empty')).toBeVisible()
  await expect(page.locator('#remake-selection')).toHaveText('尚未选择文件')
  await expect(page.getByTestId('remake-import-button')).toBeDisabled()
  await expect
    .poll(() =>
      page
        .getByTestId('remake-file-input')
        .evaluate((input) => (input as HTMLInputElement).files?.length ?? 0),
    )
    .toBe(0)
}

async function holdFirstProjectReferences(
  page: Page,
  owner: OwnerFixture,
  firstId: string,
  release: { promise: Promise<void> },
): Promise<string> {
  let held = false
  const firstReferences = `/api/workbench/workspaces/${owner.workspaceId}/workbenches/ic/projects/${firstId}/remake-references`
  await page.route('**/remake-references', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && new URL(request.url()).pathname === firstReferences && !held) {
      held = true
      const response = await route.fetch()
      await release.promise
      await route.fulfill({ response })
      return
    }
    await route.continue()
  })
  return firstReferences
}

test('切项目清空已选导入文件，迟到的参考片回执不污染新项目', async ({ page }) => {
  const owner = await makeOwner('project-scope', ['项目甲', '项目乙'])
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  const { first, second, firstReferenceId } = await prepareCrossProjectState(page, owner)
  const tracker = trackCrossProjectPlans(page, second.id, firstReferenceId)
  await expectSwitchClearsSelection(page, second.id)
  const release = deferred()
  const firstReferences = await holdFirstProjectReferences(page, owner, first.id, release)
  const firstRequest = page.waitForRequest((request) => new URL(request.url()).pathname === firstReferences)
  await page.getByTestId('remake-project-select').selectOption(first.id)
  await firstRequest
  await page.getByTestId('remake-project-select').selectOption(second.id)
  await expect(page.getByTestId('remake-project-select')).toHaveValue(second.id)
  await expect(page.getByTestId('remake-empty')).toBeVisible()
  release.release()
  await page.waitForTimeout(250)
  await expect(page.getByTestId('remake-project-select')).toHaveValue(second.id)
  await expect(page.getByTestId('remake-reference-item')).toHaveCount(0)
  await expect(page.getByTestId('remake-empty')).toBeVisible()
  await page.unroute('**/remake-references')
  tracker.stop()
  expect(tracker.crossProjectPlans, '切项目后不得用旧项目的参考片请求新项目复刻计划').toEqual([])
  expect(blocked).toEqual([])
})

test('正式入口在 390/820/1440 明暗主题下无横向溢出且布局操作零增量', async ({ page }) => {
  const owner = await makeOwner('responsive')
  const blocked: string[] = []
  await blockFoundationExternal(page, blocked)
  await loginOwner(page, owner)
  await openRemake(page, owner)
  await importReference(page)
  await createReplicaPlan(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let apiRequests = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/workbench/')) apiRequests += 1
  })
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.evaluate((nextTheme) => {
        window.localStorage.setItem('optisensus.theme', nextTheme)
        document.documentElement.dataset.theme = nextTheme
        document.documentElement.style.colorScheme = nextTheme
      }, theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(page.getByTestId('remake-import-panel')).toBeVisible()
      await expect(page.getByTestId('remake-replica-panel')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `${theme} ${width}px 不得横向溢出`).toBeLessThanOrEqual(1)
      await screenshot(page, `responsive-${theme}-${width}.png`)
    }
  }
  expect(apiRequests, '视口和主题切换不得触发额外请求').toBe(0)
  expect(blocked).toEqual([])
})
