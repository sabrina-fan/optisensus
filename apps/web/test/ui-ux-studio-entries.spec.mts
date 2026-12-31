import { expect, test, type Page } from '@playwright/test'
import { canvasFixtureDocument } from '../../api/test/support/canvas-http-fixture.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import {
  acceptInvitation,
  inviteMember,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type SessionAccount,
} from './support/permissions-web-api.mts'

let services: WebServices
let owner: SessionAccount
let space: string
let target: string
test.use({ reducedMotion: 'reduce' })
test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  owner = await createSessionAccount(api, 'entries@example.test', '创作成员')
  space = await createWorkspace(api, owner.email, '潮汐工作室')
  for (const bench of ['ic', 'cy', 'jm'] as const) {
    await grantEntitlement(api, owner.cookie, space, bench)
    for (const name of ['沿岸公路', '海风来信']) await createProject(api, owner.cookie, space, bench, name)
  }
  for (const name of ['深海序章', '日落分镜', '潮间带', '灯塔手稿']) {
    const document = name === '灯塔手稿' || name === '日落分镜' ? canvasFixtureDocument() : undefined
    document?.nodes.forEach((node, i) => {
      const columns = name === '灯塔手稿' ? 3 : 2
      node.position = { x: (i % columns) * 600, y: Math.floor(i / columns) * 440 }
    })
    const created = await permissionApiRequest(
      api,
      '/v1/workbench/workspaces/' + space + '/workbenches/ic/canvases',
      { method: 'POST', cookie: owner.cookie, body: { name, document } },
    )
    expect(created.status).toBe(201)
    if (name === '潮间带') target = (created.body.canvas as { id: string }).id
  }
})
test.afterAll(async () => {
  await services?.close()
})
test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, owner.email)
})
test.afterEach(() => expect(services.blocked).toEqual([]))
function detail(bench: string) {
  return services.webBase + '/workbench/' + bench + '?workspaceId=' + space
}

test('三台作品和工具随宽度与主题重排，画布列表只读取一次', async ({ page }, info) => {
  const methods: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/ic/canvas/' + space + '/canvases')) methods.push(r.method())
  })
  for (const bench of ['ic', 'cy', 'jm']) {
    await page.goto(detail(bench), { waitUntil: 'networkidle' })
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        await page.screenshot({
          path: info.outputPath(bench + '-' + width + '-' + colorScheme + '.png'),
          animations: 'disabled',
        })
      }
    }
  }
  expect(methods).toEqual(['GET'])
})
test('选择指定画布后直接编辑、保存并从详情重开', async ({ page }) => {
  await page.goto(detail('ic'))
  const link = page.getByRole('region', { name: '最近画布' }).getByRole('link', { name: /潮间带/ })
  await expect(link).toBeVisible()
  await link.press('Enter')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
  await page.goBack()
  await link.click()
  await expect(page.getByTestId('board-node')).toHaveCount(1)
})

test('从我的画布直接新建，只写一次并打开新作', async ({ page }) => {
  await page.goto(detail('ic'))
  const create = page.getByRole('button', { name: '新建画布', exact: true })
  await expect(create).toBeEnabled()
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/canvases')) posts.push(r.url())
  })
  const result = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/canvases'))
  await create.press('Enter')
  expect((await result).status()).toBe(201)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('未命名画布')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', /.+/)
  expect(new URL(page.url()).searchParams.get('canvasId')).toBe(
    await page.getByTestId('canvas-detail').getAttribute('data-canvas-id'),
  )
  await expect(page.getByTestId('board')).toBeVisible()
  expect(posts).toHaveLength(1)
})

async function readonlyTasks(page: Page) {
  const editor = ['script', 'save', 'generate'].map((name) => page.getByTestId('narration-task-' + name))
  const link = page.getByTestId('jm-start-project')
  const id = await page.getByRole('combobox', { name: '当前项目' }).inputValue()
  const href = '/workbench/jm/projects/' + id + '/narration?workspaceId=' + space
  await expect(link).toHaveAttribute('href', href)
  await expect(link).toContainText('只读查看')
  await expect(page.getByRole('heading', { name: '项目里还没有任务' })).toBeVisible()
  await expect(page.getByTestId('narration-task-item')).toHaveCount(0)
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByRole('button', { name: '管理人物与音色' })).toBeDisabled()
  for (const field of editor) await expect(field).toHaveCount(0)
  await page.screenshot({ path: '../../.cache/prompt/jm-empty.png' })
  const script = '海面晨雾渐散，灯塔亮起。'
  const name = '晨雾播报'
  const path = '/v1/workbench/workspaces/' + space + '/workbenches/jm/projects/' + id + '/jm/tasks'
  const stored = await permissionApiRequest(services.apiBase, path, {
    method: 'POST',
    cookie: owner.cookie,
    body: {
      kind: 'narration',
      name,
      script,
      speed: 6.3,
      budget_cny: { currency: 'CNY', amount: '0.005000' },
    },
  })
  expect(stored.status, stored.text).toBe(201)
  const taskId = (stored.body.task as { id: string }).id
  await link.click()
  await expect(page).toHaveURL(services.webBase + href)
  await expect(page.getByRole('heading', { name: '选择任务查看作品' })).toBeVisible()
  for (const field of editor) await expect(field).toHaveCount(0)
  const item = page.getByTestId('narration-task-item').filter({ hasText: name })
  await expect(item).toHaveAttribute('data-task-id', taskId)
  const read = page.waitForResponse(
    (r) => r.request().method() === 'GET' && r.url().endsWith('/jm/tasks/' + taskId),
  )
  await item.click()
  expect((await read).status()).toBe(200)
  await expect(page.getByTestId('narration-task-name')).toHaveValue(name)
  await expect(page.getByTestId('narration-task-script')).toHaveValue(script)
  for (const field of editor) await expect(field).toBeDisabled()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByRole('button', { name: '管理人物与音色' })).toBeDisabled()
  await page.screenshot({ path: '../../.cache/prompt/jm-selected.png' })
}

test('只读成员可以选择作品，不能创建画布或项目', async ({ page }) => {
  const api = services.apiBase
  const viewer = await createSessionAccount(api, 'visitor@example.test', '只读成员')
  await acceptInvitation(
    api,
    viewer.cookie,
    await inviteMember(api, owner.cookie, space, viewer.email, 'viewer'),
  )
  await loginBrowserAccount(page, services.webBase, viewer.email)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/api/workbench/'))
      writes.push(request.method() + ' ' + request.url())
  })
  for (const bench of ['ic', 'cy', 'jm']) {
    await page.goto(detail(bench))
    await expect(page.getByTestId('detail-permission')).toHaveText('只读')
    await expect(page.getByRole('button', { name: /新建画布|新建项目|新建图片工作流/ })).toHaveCount(0)
    if (bench === 'ic') await expect(page.getByRole('link', { name: /潮间带/ })).toBeVisible()
    if (bench === 'jm') await readonlyTasks(page)
  }
  expect(writes).toEqual([])
})

test('超过三张画布也可直接打开旧作，作品列表不加载逐份工程', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/ic/canvas/' + space + '/canvases/')) requests.push(request.url())
  })
  await page.goto(detail('ic'))
  const first = page.getByRole('link', { name: /深海序章/ })
  await expect(first).toBeVisible()
  expect(requests).toEqual([])
  await first.press('Enter')
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('深海序章')
})

test('读取失败可手动重试，拒绝后不显示作品或新建', async ({ page }) => {
  const url = services.webBase + '/api/ic/canvas/' + space + '/canvases'
  const list = page.getByRole('region', { name: '最近画布' })
  const attempts: string[] = []
  page.on('request', (r) => {
    if (r.url() === url) attempts.push(r.method())
  })
  await page.route(url, (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto(detail('ic'))
  await list.getByRole('button', { name: '重试' }).press('Enter')
  await expect(list.getByRole('link', { name: /潮间带/ })).toBeVisible()
  await page.route(url, (route) => route.fulfill({ status: 403 }), { times: 1 })
  await page.reload()
  await expect(list).toContainText('无权查看画布')
  await expect(list.getByRole('link')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新建画布' })).toHaveCount(0)
  expect(attempts).toEqual(['GET', 'GET', 'GET'])
})
test('即梦的旧项目可从作品行直接打开，切换宽度不清除待建项目名', async ({ page }) => {
  await page.goto(detail('jm'))
  const open = page.getByRole('link', { name: /沿岸公路.*打开制作台/ })
  await expect(open).toBeVisible()
  await page.getByRole('button', { name: '新建项目' }).press('Enter')
  const input = page.getByLabel('项目名称')
  await input.fill('月下长街')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(input).toHaveValue('月下长街')
  await input.press('Escape')
  await open.press('Enter')
  await expect(page.getByTestId('narration-project-name')).toHaveText('沿岸公路')
})

test('CY 选择工程后宽窄切换仍打开选中工程的正式取帧台', async ({ page }) => {
  await page.goto(detail('cy'))
  const studio = page.getByRole('region', { name: 'CY 创作工作台' })
  const select = studio.getByRole('combobox', { name: '当前项目' })
  const [id] = await select.selectOption({ label: '沿岸公路' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(select).toHaveValue(id!)
  const link = studio.getByRole('link', { name: '取帧任务' })
  const path = '/workbench/cy/projects/' + id + '/frame-jobs?workspaceId=' + space + '&studio=1'
  await expect(link).toHaveAttribute('href', path)
  await link.press('Enter')
  await expect(page).toHaveURL(services.webBase + path)
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
})

test('画布与项目更新时间按同一浏览器时区显示', async ({ page }) => {
  await page.goto(detail('ic'))
  await expect(page.getByRole('link', { name: /潮间带/ })).toBeVisible()
  for (const group of ['最近画布', '项目快捷入口']) {
    const time = page.getByRole('region', { name: group }).locator('time').first()
    const expected = await time.evaluate((node) =>
      new Date(node.getAttribute('datetime')!).toLocaleString('zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    )
    await expect(time).toHaveText(expected)
  }
})

test('只从目录展示已存节点关系，空稿无缩略图，按作品打开', async ({ page }) => {
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/ic/canvas/')) reads.push(new URL(r.url()).pathname)
  })
  await page.goto(detail('ic'))
  const saved = page.getByRole('link', { name: /灯塔手稿/ })
  await expect(saved.locator('svg')).toBeVisible()
  await expect(saved.locator('line')).toHaveCount(2)
  await expect(page.getByRole('link', { name: /深海序章/ }).locator('svg,img')).toHaveCount(0)
  expect(reads).toEqual(['/api/ic/canvas/' + space + '/canvases'])
  await saved.press('Enter')
  await expect(page.getByTestId('board-node')).toHaveCount(6)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('灯塔手稿')
  const board = page.getByTestId('board')
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(board).toBeInViewport({ ratio: 0.9 })
    const box = await board.boundingBox()
    expect(box!.width).toBeGreaterThan(width * 0.6)
    expect(box!.height).toBeGreaterThan(422)
    await page.screenshot({
      path: test.info().outputPath('opened-' + width + '.png'),
      animations: 'disabled',
    })
  }
})

test('JM 单项目进入即显示任务栏和文案，无自动创建或派单', async ({ page }, info) => {
  const id = await createWorkspace(services.apiBase, owner.email, '潮声录音棚')
  await grantEntitlement(services.apiBase, owner.cookie, id, 'jm')
  await createProject(services.apiBase, owner.cookie, id, 'jm', '海岸漫步')
  const writes: string[] = []
  page.on('request', (r) => {
    if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  await page.goto(services.webBase + '/workbench/jm?workspaceId=' + id, { waitUntil: 'networkidle' })
  await page.screenshot({ path: info.outputPath('jm-single.png') })
  await expect(page.getByTestId('narration-task-panel')).toBeVisible()
  await expect(page.getByTestId('narration-task-script')).toBeEditable()
  const script = page.getByTestId('narration-task-script')
  const copy = '灯塔下的步道。\n潮水涌上海岸，SeasideStudio2026EditionWithLongEnglishWords 与 12 km 环线。'
  await script.fill(copy)
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.press('Enter')
  await page.getByRole('button', { name: '播放分镜台词' }).press('Enter')
  await page.getByRole('button', { name: '暂停分镜台词' }).press('Enter')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(second).toHaveAttribute('aria-pressed', 'true')
    await expect(script).toHaveValue(copy)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  expect(writes).toEqual([])
})

test('JM 选择项目后返回原项目，未知项目不代开，未登录不加载任务', async ({ page }) => {
  await page.goto(detail('jm'))
  const picker = page.getByRole('combobox', { name: '当前项目' })
  const initial = await picker.inputValue()
  const [chosen] = await picker.selectOption({ label: '沿岸公路' })
  await expect(page).toHaveURL(detail('jm') + '&projectId=' + chosen)
  await expect(picker).toHaveValue(chosen!)
  await expect(page.getByTestId('jm-start-project')).toHaveAttribute(
    'href',
    '/workbench/jm/projects/' + chosen + '/narration?workspaceId=' + space,
  )
  await expect(page.getByTestId('narration-task-script')).toHaveValue('')
  await page.goBack()
  await expect(picker).toHaveValue(initial)
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/jm/tasks')) reads.push(r.url())
  })
  await page.goto(detail('jm') + '&projectId=prj_inaccessible')
  await expect(page.getByText(/该项目不可用/)).toBeVisible()
  await expect(page.getByTestId('narration-workspace')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新建项目' })).toBeVisible()
  await page.context().clearCookies()
  await page.goto(detail('jm'))
  await expect(page).toHaveURL(/\/login/)
  expect(reads).toEqual([])
})

test('JM 加载失败重试保留输入，键盘切带看、素材库和项目管理可返回', async ({ page }, info) => {
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/jm/models',
    async (route) => {
      await hold
      await route.fulfill({ status: 503, json: { message: '服务暂不可用' } })
    },
    { times: 1 },
  )
  await page.goto(detail('jm'), { waitUntil: 'domcontentloaded' })
  try {
    await expect(page.getByTestId('narration-loading')).toBeVisible()
    await page.screenshot({ path: info.outputPath('loading.png') })
  } finally {
    release()
  }
  await expect(page.getByTestId('narration-load-error')).toBeVisible()
  await page.screenshot({ path: info.outputPath('error.png') })
  const script = page.getByTestId('narration-task-script')
  const copy = '山谷晨光。\n沿岸步道 12 km，欢迎来到 Seaside Studio。'
  await script.fill(copy)
  await page.getByRole('button', { name: '重新加载任务与授权' }).press('Enter')
  await expect(page.getByTestId('narration-load-error')).toHaveCount(0)
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
  await page.getByRole('radio', { name: '连续口播' }).press('ArrowRight')
  await expect(page.getByRole('radio', { name: '场景带看' })).toBeChecked()
  await expect(script).toHaveValue(copy)
  const library = page.getByRole('button', { name: '管理人物与音色' })
  await library.press('Enter')
  await expect(page.getByRole('dialog', { name: '人物与音色素材库' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '人物与音色素材库' })).toHaveCount(0)
  await expect(library).toBeFocused()
  await expect(script).toHaveValue(copy)
  const management = page.getByRole('link', { name: '项目管理', exact: true })
  await expect(management).toBeVisible()
  await management.press('Enter')
  await expect(page.getByTestId('detail-project-list')).toBeInViewport()
  await page.goBack()
  await expect(script).toHaveValue(copy)
})
