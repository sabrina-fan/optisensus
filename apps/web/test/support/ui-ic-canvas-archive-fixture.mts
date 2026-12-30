import { expect, test, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type SessionAccount,
} from './permissions-web-api.mts'

export type ArchiveFixture = {
  services: WebServices
  account: SessionAccount
  workspaceId: string
  canvases: { id: string; name: string }[]
}

export type ArchiveFixtureOptions = {
  readThroughPlatform?: boolean
  email: string
  accountName: string
  workspaceName: string
  canvasCount: number
  canvasName: (index: number) => string
}

export function canvasesPath(workspace: string) {
  return '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases'
}

export function canvasPath(workspace: string, canvasId: string) {
  return canvasesPath(workspace) + '/' + canvasId
}

export function browserCanvasPath(workspace: string, suffix = '') {
  return '/api/ic/canvas/' + workspace + suffix
}

export function wait(ms: number) {
  return new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms))
}

export async function frames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolveFrame) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame())),
      ),
  )
}

export function canvasItem(page: Page, canvasId: string) {
  return page.locator('[data-testid="canvas-item"][data-canvas-id="' + canvasId + '"]')
}

export async function doubleSubmit(button: Locator) {
  await button.evaluate((element) => {
    const control = element as HTMLButtonElement
    control.focus()
    control.click()
    control.click()
  })
}

export function recordCanvasRequests(page: Page, workspace: string) {
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith(browserCanvasPath(workspace))) {
      requests.push(request.method() + ' ' + url.pathname)
    }
  })
  return requests
}

async function prepareArchivePage(page: Page, fixture: ArchiveFixture) {
  await blockExternal(page, fixture.services.webBase, fixture.services.blocked)
  const split = fixture.account.cookie.indexOf('=')
  await page.context().addCookies([
    {
      name: fixture.account.cookie.slice(0, split),
      value: fixture.account.cookie.slice(split + 1).split(';', 1)[0] ?? '',
      url: fixture.services.webBase,
    },
  ])
}

function expectNoBlockedExternal(fixture: ArchiveFixture) {
  expect(fixture.services.blocked).toEqual([])
}

export async function expectListRecovered(page: Page, selectedId: string, refresh: Locator) {
  await expect(page.getByTestId('canvas-list-error')).toHaveCount(0)
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', selectedId)
  await expect(refresh).toBeFocused()
}

export async function openWorkspace(
  page: Page,
  fixture: ArchiveFixture,
  workspace: string,
  canvasId?: string,
) {
  const params = new URLSearchParams({ workspaceId: workspace })
  if (canvasId) params.set('canvasId', canvasId)
  await page.goto(fixture.services.webBase + '/ic-001/canvas?' + params)
  await expect(page.getByTestId('canvas-archive-workbench')).toHaveAttribute('data-workspace-id', workspace)
}

let workspaceSequence = 0

export async function seedWorkspace(fixture: ArchiveFixture, prefix: string, count: number) {
  workspaceSequence += 1
  const workspace = await createWorkspace(
    fixture.services.apiBase,
    fixture.account.email,
    prefix + ' ' + workspaceSequence,
  )
  await grantEntitlement(fixture.services.apiBase, fixture.account.cookie, workspace, 'ic')
  const ids: string[] = []
  for (let index = 1; index <= count; index += 1) {
    const created = await permissionApiRequest(fixture.services.apiBase, canvasesPath(workspace), {
      method: 'POST',
      cookie: fixture.account.cookie,
      body: { name: prefix + ' 画布 ' + index },
    })
    expect(created.status).toBe(201)
    ids.push((created.body.canvas as { id: string }).id)
  }
  return { workspace, ids }
}

async function startArchiveFixture(options: ArchiveFixtureOptions) {
  const services = await startWebServices({ readThroughPlatform: options.readThroughPlatform ?? false })
  const account = await createSessionAccount(services.apiBase, options.email, options.accountName)
  const workspaceId = await createWorkspace(services.apiBase, account.email, options.workspaceName)
  await grantEntitlement(services.apiBase, account.cookie, workspaceId, 'ic')
  const canvases: ArchiveFixture['canvases'] = []
  for (let index = 1; index <= options.canvasCount; index += 1) {
    const name = options.canvasName(index)
    const created = await permissionApiRequest(services.apiBase, canvasesPath(workspaceId), {
      method: 'POST',
      cookie: account.cookie,
      body: { name },
    })
    expect(created.status).toBe(201)
    canvases.push({ id: (created.body.canvas as { id: string }).id, name })
  }
  return { services, account, workspaceId, canvases } satisfies ArchiveFixture
}

function requireFixture(fixture: ArchiveFixture | undefined) {
  if (!fixture) throw new Error('档案夹具尚未初始化')
  return fixture
}

export function registerArchiveSuite(options: ArchiveFixtureOptions) {
  let fixture: ArchiveFixture | undefined
  test.beforeAll(async () => {
    fixture = await startArchiveFixture(options)
  })
  test.afterAll(async () => {
    await fixture?.services.close()
  })
  test.beforeEach(async ({ page }) => {
    await prepareArchivePage(page, requireFixture(fixture))
  })
  test.afterEach(() => {
    expectNoBlockedExternal(requireFixture(fixture))
  })
  return () => requireFixture(fixture)
}

export async function signInAs(page: Page, fixture: ArchiveFixture, session: SessionAccount) {
  const split = session.cookie.indexOf('=')
  await page.context().clearCookies()
  await page.context().addCookies([
    {
      name: session.cookie.slice(0, split),
      value: session.cookie.slice(split + 1).split(';', 1)[0] ?? '',
      url: fixture.services.webBase,
    },
  ])
}

export async function showLibraryPane(page: Page) {
  const navigation = page.getByRole('navigation', { name: '画布侧栏' })
  await navigation.getByRole('button', { name: '画布', exact: true }).press('Enter')
  await expect(page.getByRole('region', { name: '画布库' })).toBeInViewport()
}

export async function showDetailPane(page: Page) {
  const navigation = page.getByRole('navigation', { name: '画布侧栏' })
  await navigation.getByRole('button', { name: '工具', exact: true }).press('Enter')
  await expect(page.getByTestId('canvas-detail')).toBeInViewport()
}

export async function openLibrary(page: Page, fixture: ArchiveFixture) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(fixture.services.webBase + '/ic-001/canvas?workspaceId=' + fixture.workspaceId)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', fixture.canvases[0]!.id)
}
