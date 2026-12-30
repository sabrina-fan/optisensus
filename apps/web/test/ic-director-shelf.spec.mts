import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test as base, type Page } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'

const workspace = 'space'
const route = '/ic-001/canvas?workspaceId=' + workspace
const lab = '/ic-005/director-lab?workspaceId=' + workspace + '&canvasId='
const item = {
  id: 'bnd_00000000-0000-0000-0000-000000000001',
  kind: 'ic-director',
  key: 'stage',
  source: 'ic',
  visibility: 'shared',
  title: '分镜取景指南',
  version: 1,
  revision: 1,
  mediaCount: 0,
  payload: {},
  media: [],
}
function canvas(id: string, name: string) {
  const date = '2026-01-01T00:00:00Z'
  return {
    id,
    name,
    version: 1,
    status: 'active',
    createdAt: date,
    updatedAt: date,
    deletedAt: null,
    document: {
      viewport: { x: 0, y: 0, k: 1 },
      backgroundMode: 'dots',
      showImageInfo: true,
      nodes: [],
      edges: [],
      media: [],
      chatSessions: [],
      activeChatId: null,
      agentConfig: null,
      autoTitlePending: false,
      sidePanel: { open: true, width: 280 },
      agentPanel: { open: false, width: 390 },
    },
  }
}
function model() {
  return {
    boards: [canvas('one', '开场'), canvas('two', '海边分镜')],
    writes: 0,
    canWrite: true,
    revoked: false,
    failList: false,
  }
}
type State = ReturnType<typeof model>
function response(state: State, path: string) {
  const { canWrite, revoked, boards } = state
  if (path === '/v1/workbench') {
    return {
      status: 'ok',
      user: { id: 'demo', name: '合成成员', email: 'demo@example.test', role: 'user' },
      entry: { id: 'home', protected: true },
    }
  }
  if (path === '/api/auth/get-session') return { user: { id: 'demo' } }
  if (path === '/v1/workbench/workbenches') {
    const entry = {
      workbench: 'ic',
      label: 'IC',
      role: canWrite ? 'admin' : 'viewer',
      canConfigure: canWrite,
      canManageMembers: canWrite,
      entitlementId: 'ic-demo',
      canWrite,
      projects: [],
    }
    return {
      status: 'ok',
      workspaces: revoked ? [] : [{ id: workspace, name: '合成空间', workbenches: [entry] }],
    }
  }
  const board = boards.find((b) => path === '/v1/workbench/workspaces/space/workbenches/ic/canvases/' + b.id)
  return board ? { status: 'ok', canvas: board } : undefined
}
async function siteFor(state: State) {
  const api = createServer((req, res) => {
    const data =
      req.headers.cookie === 'better-auth.session_token=synthetic'
        ? response(state, req.url ?? '')
        : undefined
    res.writeHead(data ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(data ?? {}))
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  try {
    const addr = api.address()
    if (!addr || typeof addr === 'string') throw Error('合成服务启动失败')
    const web = await startOnFreePort({
      args: [webEntry],
      cwd: webDir,
      label: 'IC 导演台资料架',
      env: (port) => ({
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: 'http://127.0.0.1:' + addr.port,
      }),
      health: (port) => 'http://127.0.0.1:' + port + '/api/health',
    })
    return {
      origin: 'http://127.0.0.1:' + web.port,
      async close() {
        await web.running.stop()
        api.close()
      },
    }
  } catch (e) {
    api.close()
    throw e
  }
}
async function intercept(page: Page, origin: string, state: State) {
  const bundles = origin + '/api/workbench/workspaces/space/workbenches/ic/bundles'
  await page.route(bundles, (r) => r.fulfill({ json: { items: [item], canWrite: state.canWrite } }))
  await page.route(bundles + '/' + item.id, (r) => r.fulfill({ json: { item } }))
  const basePath = origin + '/api/ic/canvas/space/canvases'
  await page.route(basePath, (r) => {
    if (r.request().method() === 'POST') {
      state.writes++
      const created = canvas('new', '未命名画布')
      state.boards.push(created)
      return r.fulfill({ status: 201, json: { status: 'ok', canvas: created } })
    }
    if (state.failList) return r.fulfill({ status: 503, json: { message: '作品暂不可用' } })
    return r.fulfill({ json: { status: 'ok', canvases: state.boards } })
  })
  await page.route(basePath + '/*', (r) =>
    r.fulfill({
      json: { status: 'ok', canvas: state.boards.find((b) => r.request().url() === basePath + '/' + b.id) },
    }),
  )
}
const test = base.extend<{ site: State & { origin: string } }>({
  site: async ({ page }, use) => {
    const state = model()
    const service = await siteFor(state)
    const blocked: string[] = []
    try {
      const { origin } = service
      await blockExternal(page, origin, blocked)
      await page
        .context()
        .addCookies([{ name: 'better-auth.session_token', value: 'synthetic', url: origin }])
      await intercept(page, origin, state)
      await use(Object.assign(state, { origin }))
      expect(blocked).toEqual([])
    } finally {
      await service.close()
    }
  },
})
async function open(page: Page, site: State & { origin: string }, query = '') {
  await page.goto(site.origin + route + query + '#ic-data')
  if (site.boards.length && !site.failList && !query)
    await expect(page.getByTestId('canvas-detail')).toBeAttached()
  const shelf = page.locator('#ic-data')
  const select = shelf.getByRole('button', { name: item.title })
  await select.press('Enter')
  await expect(shelf.getByRole('heading', { name: item.title })).toBeVisible()
  return shelf
}
function requestGate() {
  let resolve!: () => void
  const promise = new Promise<void>((release) => {
    resolve = release
  })
  return { promise, resolve }
}

async function shots(page: Page, label: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      const shelf = page.locator('#ic-data')
      if (label !== 'revoked')
        await shelf.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
      await page.screenshot({
        path:
          '../../.cache/ux-matrix-1229/impeccable/after/' + label + '-' + width + '-' + colorScheme + '.png',
        animations: 'disabled',
      })
    }
  }
}
test('当前画布与切换选择都带授权参数，返回不丢草稿', async ({ page, site }) => {
  const shelf = await open(page, site)
  await shots(page, 'write')
  const link = shelf.getByRole('link', { name: /导演台/u })
  await expect(link).toHaveAttribute('href', lab + 'one')
  await page.getByTestId('canvas-item').filter({ hasText: '海边分镜' }).press('Enter')
  await expect(link).toHaveAttribute('href', lab + 'two')
  const input = page.getByTestId('canvas-name-input')
  await input.fill('待确认的新标题')
  const [target] = await Promise.all([page.waitForEvent('popup'), link.press('Enter')])
  await expect(target.getByTestId('director-lab')).toBeVisible()
  await target.close()
  await expect(input).toHaveValue('待确认的新标题')
  await expect(link).toBeFocused()
  expect(site.writes).toBe(0)
})
test('只读保留指南，不显示导演台写入口', async ({ page, site }) => {
  site.canWrite = false
  const shelf = await open(page, site)
  await shots(page, 'viewer')
  await expect(shelf.getByRole('link', { name: /导演台/u })).toHaveCount(0)
  await expect(shelf).toContainText('编辑权限')
})
test('没有画布时明确新建，不能裸跳', async ({ page, site }) => {
  site.boards = []
  const shelf = await open(page, site)
  await shots(page, 'empty-shelf')
  await expect(shelf.getByRole('link', { name: /导演台/u })).toHaveCount(0)
  await shelf.getByRole('button', { name: '新建空白画布' }).press('Enter')
  const link = shelf.getByRole('link', { name: /导演台/u })
  await expect(link).toHaveAttribute('href', lab + 'new')
  await expect(link).toBeFocused()
  expect(site.writes).toBe(1)
})

test('未授权指定画布不回退，允许键盘重新选择', async ({ page, site }) => {
  const shelf = await open(page, site, '&canvasId=unknown')
  await expect(shelf.locator('a')).toHaveCount(0)
  await expect(shelf.getByRole('button', { name: '选择画布' })).toBeVisible()
  await shelf.getByRole('button', { name: '选择画布' }).press('Enter')
  await expect(page.getByTestId('canvas-item').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(shelf.locator('a')).toHaveAttribute('href', lab + 'one')
  expect(site.writes).toBe(0)
})

test('切换中、失败和重新加载均不借用上张画布', async ({ page, site }) => {
  const shelf = await open(page, site)
  const link = shelf.locator('a')
  const next = page.getByTestId('canvas-item').last()
  const pending = requestGate()
  await page.route(
    site.origin + '/api/ic/canvas/space/canvases/two',
    async (r) => {
      await pending.promise
      await r.fulfill({ status: 403, json: { message: '无法打开此画布' } })
    },
    { times: 1 },
  )
  await next.press('Enter')
  try {
    await expect(shelf.getByRole('status')).toBeVisible()
    await expect(link).toHaveCount(0)
    await shots(page, 'loading')
  } finally {
    pending.resolve()
  }
  await expect(shelf.getByRole('status')).toHaveCount(0)
  await expect(link).toHaveCount(0)
  await shots(page, 'failed')
  await next.press('Enter')
  await expect(link).toHaveAttribute('href', lab + 'two')
  await expect(next).toBeFocused()
})

test('刷新失败可以恢复，撤权后再次鉴权，返回隐藏入口', async ({ page, site }) => {
  site.failList = true
  const shelf = await open(page, site)
  await expect(shelf.locator('a')).toHaveCount(0)
  site.failList = false
  await page.getByTestId('canvas-refresh-button').click()
  await page.getByTestId('canvas-item').first().click()
  const link = shelf.getByRole('link', { name: /导演台/u })
  await expect(link).toHaveAttribute('href', lab + 'one')
  site.revoked = true
  await link.press('Enter')
  await expect(page.getByTestId('director-lab-denied')).toBeVisible()
  const back = page.getByRole('link', { name: '打开画布项目管理' })
  await expect(back).toHaveAttribute('href', route + '&canvasId=one')
  await shots(page, 'revoked')
  await back.press('Enter')
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  await expect(page.locator('#ic-data')).toHaveCount(0)
  expect(site.writes).toBe(0)
})

test('长画布名按原文换行，字体回退后入口不横溢', async ({ page, site }) => {
  const title = '开场 Camera 01 · ' + 'Take_2026_'.repeat(11)
  site.boards = [canvas('long', title)]
  const shelf = await open(page, site)
  await expect(shelf).toContainText(title)
  await page.addStyleTag({ content: '#ic-data {font-family: MissingFont, system-ui, sans-serif}' })
  await shots(page, 'fallback')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    expect(
      await shelf.evaluate((el) =>
        [el, ...el.querySelectorAll('div,p')].every((node) => node.scrollWidth <= node.clientWidth + 1),
      ),
    ).toBe(true)
  }
})

test('画布编辑未保存时资料架不可操作，撤销后恢复', async ({ page, site }) => {
  await page.goto(site.origin + route)
  await expect(page.getByTestId('canvas-detail')).toBeAttached()
  const shelf = page.locator('#ic-data')
  await shelf.locator('summary').click()
  await shelf.getByRole('button', { name: item.title }).click()
  await expect(shelf.getByRole('link')).toHaveAttribute('href', lab + 'one')
  await page.getByRole('button', { name: '添加文本', exact: true }).press('Enter')
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  await expect(page.locator('#canvas-library')).toHaveAttribute('inert', '')
  await expect(shelf.locator('a')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(shelf.getByRole('link')).toHaveAttribute('href', lab + 'one')
  expect(site.writes).toBe(0)
})

test('刷新资料发现授权降级后隐藏入口', async ({ page, site }) => {
  const shelf = await open(page, site)
  await expect(shelf.getByRole('link')).toHaveAttribute('href', lab + 'one')
  site.canWrite = false
  await shelf.getByRole('button', { name: '刷新资料' }).click()
  await shelf.getByRole('button', { name: item.title }).click()
  await expect(shelf.getByRole('heading', { name: item.title })).toBeVisible()
  await expect(shelf.locator('a')).toHaveCount(0)
  await expect(shelf).toContainText('编辑权限')
})

test('新建失败保留资料，可以重试，连续按键只发起一次新建', async ({ page, site }) => {
  site.boards = []
  const shelf = await open(page, site)
  const button = shelf.getByRole('button', { name: '新建空白画布' })
  const pending = requestGate()
  let calls = 0
  await page.route(site.origin + '/api/ic/canvas/space/canvases', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback()
    calls++
    if (calls > 1) return r.fallback()
    await pending.promise
    return r.fulfill({ status: 503, json: { message: '新建画布失败' } })
  })
  await button.press('Enter')
  try {
    await page.keyboard.press('Enter')
    await expect(shelf.getByRole('status')).toBeVisible()
    await expect(shelf.locator('a')).toHaveCount(0)
  } finally {
    pending.resolve()
  }
  await expect(shelf).toContainText('新建画布失败')
  expect(calls).toBe(1)
  await button.press('Enter')
  await expect(shelf.locator('a')).toHaveAttribute('href', lab + 'new')
  expect(calls).toBe(2)
  expect(site.writes).toBe(1)
})
