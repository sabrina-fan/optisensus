import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

let services: WebServices
let owner: SessionAccount
let other: SessionAccount
test.use({ actionTimeout: 8000, reducedMotion: 'reduce', serviceWorkers: 'block', trace: 'off' })
test.beforeAll(async () => {
  services = await startWebServices()
  owner = await createSessionAccount(services.apiBase, 'coast@example.test', '海岸作者')
  other = await createSessionAccount(services.apiBase, 'harbor@example.test', '码头作者')
})
test.afterAll(async () => {
  await services?.close()
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
  expect(services.modelSimulator.requests.filter((request) => request.method === 'POST')).toHaveLength(0)
})
function trackNetwork(page: Page) {
  const responses: URL[] = []
  const writes: string[] = []
  page.on('response', (r) => responses.push(new URL(r.url())))
  page.on('request', (r) => {
    if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  return { responses, writes }
}

const deniedItem = 'bnd_00000000-0000-4000-8000-000000000001'
async function draftPage(page: Page) {
  const api = services.apiBase
  await blockExternal(page, services.webBase, services.blocked)
  const workspaceId = await createWorkspace(api, owner.email, '海岸工作室')
  await grantEntitlement(api, owner.cookie, workspaceId, 'jm')
  const project = await createProject(api, owner.cookie, workspaceId, 'jm', '海岸口播')
  const base = '/api/workbench/workspaces/' + workspaceId + '/workbenches/jm'
  await login(page, services.webBase, owner.cookie)
  await page.goto(
    services.webBase + '/workbench/jm?workspaceId=' + workspaceId + '&projectId=' + project.id,
    { waitUntil: 'networkidle' },
  )
  const script = page.getByTestId('narration-task-script')
  await script.fill('海岸清晨，保留这段未保存的口播。')
  return { base, script, project, workspaceId }
}

test('单项资料 403 保留首页未存口播和键盘入口', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { base, script } = await draftPage(page)
  const network = trackNetwork(page)
  const item = base + '/bundles/' + deniedItem
  await page.route(services.webBase + base + '/bundles', (route) =>
    route.fulfill({
      json: {
        canWrite: true,
        items: [
          {
            id: deniedItem,
            key: 'coast',
            title: '海岸',
            source: 'jm',
            kind: 'jm-scene',
            visibility: 'shared',
            version: 1,
            revision: 1,
            mediaCount: 1,
          },
        ],
      },
    }),
  )
  await page.route(services.webBase + item, (route) =>
    route.fulfill({ status: 403, json: { code: 'BUNDLE_FORBIDDEN', message: 'private-item-marker' } }),
  )
  const open = page.getByRole('button', { name: '选预设', exact: true })
  const response = page.waitForResponse(services.webBase + item, { timeout: 8000 })
  await open.press('Enter')
  expect((await response).status()).toBe(403)
  await expect(page.getByTestId('jm-presets').getByRole('alert')).toBeVisible()
  expect(network.responses.filter((row) => row.pathname === '/api/workbench')).toHaveLength(1)
  expect(network.responses.filter((row) => row.pathname === base + '/projects')).toHaveLength(1)
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: info.outputPath(width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
  await expect(script).toHaveValue('海岸清晨，保留这段未保存的口播。')
  await expect(page.locator('body')).not.toContainText('private-item-marker')
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await info.attach('requests', {
    body: JSON.stringify(network.responses.map((row) => row.pathname)),
    contentType: 'application/json',
  })
  await page.screenshot({ path: info.outputPath('draft.png') })
  expect(network.responses.filter((row) => row.pathname === item)).toHaveLength(1)
  expect(network.writes).toEqual([])
})

async function fetchStatus(page: Page, path: string, method = 'GET') {
  return page.evaluate(
    async ({ url, verb }) => {
      try {
        const response = await fetch(url, { method: verb })
        return response.status
      } catch (error) {
        return error instanceof DOMException ? error.name : 'failed'
      }
    },
    { url: path, verb: method },
  )
}

test('项目拒绝后以新的授权快照为准，复核期间不派发写入', async ({ page }) => {
  const { base, project } = await draftPage(page)
  const network = trackNetwork(page)
  const denied = base + '/projects/' + project.id + '/tasks'
  const scope = base + '/projects'
  let release!: () => void
  const hold = new Promise<void>((done) => {
    release = done
  })
  await page.route(services.webBase + denied, (route) =>
    route.fulfill({ status: 403, json: { code: 'PROJECT_FORBIDDEN' } }),
  )
  await page.route(services.webBase + scope, async (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 409 })
    const response = await route.fetch()
    const body = (await response.json()) as { projects: { id: string }[] }
    await hold
    await route.fulfill({
      response,
      json: { ...body, projects: body.projects.filter((row) => row.id !== project.id) },
    })
  })
  const pending = page.waitForRequest(services.webBase + scope, { timeout: 5000 })
  const status = fetchStatus(page, denied)
  try {
    await pending
    expect(await fetchStatus(page, scope, 'POST')).toBe('AbortError')
  } finally {
    release()
  }
  expect(await status).toBe(403)
  await expect(page.getByTestId('workbench-access-permissions')).toBeVisible()
  await expect(page.getByTestId('workbench-detail')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(project.name)
  await expect(page.getByTestId('workbench-access-primary')).toBeFocused()
  expect(network.writes).toEqual([])
})

test('不明拒绝后复核切号，不展示旧项目', async ({ page }) => {
  const { base, project } = await draftPage(page)
  const network = trackNetwork(page)
  const denied = base + '/bundles/' + deniedItem
  await page.route(services.webBase + denied, (route) =>
    route.fulfill({ status: 403, body: 'private-denial' }),
  )
  await login(page, services.webBase, other.cookie)
  expect(await fetchStatus(page, denied)).toBe(403)
  await expect(page.getByTestId('workbench-access-changed')).toBeVisible()
  await expect(page.getByTestId('workbench-detail')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(project.name)
  await expect(page.getByTestId('narration-task-script')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('private-denial')
  expect(network.responses.filter((r) => r.pathname === '/api/workbench')).toHaveLength(1)
  expect(network.responses.filter((r) => r.pathname === base + '/projects')).toHaveLength(0)
  expect(network.writes).toEqual([])
})

test('拒绝前发起的写前检查即使迟到成功也不能放行写入', async ({ page }) => {
  const { base, script } = await draftPage(page)
  const network = trackNetwork(page)
  const scope = base + '/projects'
  const item = base + '/bundles/' + deniedItem
  let first = true
  let release!: () => void
  const hold = new Promise<void>((done) => {
    release = done
  })
  await page.route(services.webBase + scope, async (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 409 })
    if (!first) return route.continue()
    first = false
    const response = await route.fetch()
    await hold
    await route.fulfill({ response })
  })
  await page.route(services.webBase + item, (route) => route.fulfill({ status: 403, body: 'unknown' }))
  const checking = page.waitForRequest(services.webBase + scope, { timeout: 5000 })
  const writing = fetchStatus(page, scope, 'POST')
  try {
    await checking
    expect(await fetchStatus(page, item)).toBe(403)
    expect(network.responses.filter((r) => r.pathname === scope)).toHaveLength(1)
  } finally {
    release()
  }
  expect(await writing).toBe('AbortError')
  expect(network.responses.filter((r) => r.pathname === '/api/workbench')).toHaveLength(2)
  expect(network.writes).toEqual([])
  await expect(script).toBeFocused()
  await expect(script).toHaveValue('海岸清晨，保留这段未保存的口播。')
})

test('动作被拒后只复核权限，原始错误交还调用方且不重派', async ({ page }) => {
  const { base, script } = await draftPage(page)
  const network = trackNetwork(page)
  const target = base + '/bundles/' + deniedItem + '/copy'
  await page.route(services.webBase + target, (route) =>
    route.fulfill({ status: 403, json: { code: 'ROLE_FORBIDDEN' } }),
  )
  const result = await page.evaluate(async (url) => {
    const response = await fetch(url, { method: 'POST' })
    return { status: response.status, body: (await response.json()) as unknown }
  }, target)
  expect(result).toEqual({ status: 403, body: { code: 'ROLE_FORBIDDEN' } })
  expect(network.writes).toEqual(['POST ' + target])
  expect(network.responses.filter((r) => r.pathname === '/api/workbench')).toHaveLength(2)
  expect(network.responses.filter((r) => r.pathname === base + '/projects')).toHaveLength(2)
  await expect(script).toBeFocused()
  await expect(script).toHaveValue('海岸清晨，保留这段未保存的口播。')
})

test('未知拒绝且无法复核时撤下旧内容并阻断后续操作', async ({ page }) => {
  const { base, project } = await draftPage(page)
  const network = trackNetwork(page)
  const item = base + '/bundles/' + deniedItem
  await page.route(services.webBase + item, (route) => route.fulfill({ status: 403 }))
  await page.route(services.webBase + base + '/projects', (route) => route.fulfill({ status: 503 }))
  expect(await fetchStatus(page, item)).toBe(403)
  await expect(page.getByTestId('workbench-access-unavailable')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(project.name)
  await expect(page.getByTestId('narration-task-script')).toHaveCount(0)
  expect(await fetchStatus(page, item, 'POST')).toBe('AbortError')
  expect(network.writes).toEqual([])
})
