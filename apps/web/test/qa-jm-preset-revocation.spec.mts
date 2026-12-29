import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import {
  createActiveAccount,
  inviteMember,
  removeMember,
} from '../../api/test/support/permissions-http-flow.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

async function publish(h: Harness, root: string, owner: string) {
  const release = execFileSync('python3', ['-B', '-m', 'tools.bundle_release.test_jm', root, owner, '1'], {
    cwd: resolve('../..'),
    encoding: 'utf8',
    timeout: 10000,
  }).trim()
  const admin = (name: string, body: object) =>
    flowAdminRequest(h.context(), '/v1/admin/bundles/' + name, { method: 'POST', body })
  const preview = await admin('preflight', { release })
  expect(preview.status).toBe(200)
  const { digest } = preview.body as { digest: string }
  expect((await admin('publish', { release, digest, targetUserId: owner })).status).toBe(201)
}

async function openPresets(page: Page) {
  const panel = page.getByTestId('jm-presets')
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await panel.getByRole('button', { name: '花园', exact: true }).click()
  await expect(panel.getByRole('img', { name: '花园', exact: true })).toBeVisible()
  return panel.getByRole('button', { name: '选用并留存此版本' })
}

async function cleared(page: Page) {
  for (const key of [
    'jm-presets',
    'narration-task-script',
    'narration-task-save',
    'jm-cost-summary',
    'narration-task-item',
  ]) {
    await expect(page.getByTestId(key)).toHaveCount(0)
  }
  await expect(page.locator('img[src*="/bundles/"]')).toHaveCount(0)
}

type Scenario = Awaited<ReturnType<Harness['scenario']>>
async function exercise(
  page: Page,
  run: (h: Harness, sc: Scenario, origin: string, memberId: string) => Promise<void>,
) {
  page.setDefaultTimeout(10000)
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const sc = await h.scenario('jm-presets', 'jm')
        const { account, workspaceId } = sc.group
        await publish(h, files.root, account.userId)
        const member = await createActiveAccount(h.context(), 'preset-member@example.test', '素材编辑')
        await inviteMember(h.context(), account.cookie, workspaceId, member.email, 'admin')
        await login(page, origin, member.cookie)
        await page.goto(
          origin + '/workbench/jm/projects/' + sc.project.id + '/narration?workspaceId=' + workspaceId,
        )
        await expect(page.getByTestId('narration-task-new')).toBeEnabled()
        await page.getByTestId('narration-task-script').fill('未保存的手稿')
        const posts: string[] = []
        page.on('request', (r) => {
          if (r.method() !== 'GET' && /\/(bundles|jm\/tasks)\b/u.test(r.url())) posts.push(r.method())
        })
        await run(h, sc, origin, member.userId)
        expect(posts).toEqual([])
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toHaveLength(0)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
}

test('JM 预设单项拒绝和暂时失败保留草稿，工作台撤权清空，恢复后可重新进入', async ({ page }) => {
  await exercise(page, async (h, { group }, _origin, memberId) => {
    const apply = await openPresets(page)
    const pattern = '**/bundles/bnd_*'
    for (const status of [403, 404, 503]) {
      await page.route(pattern, (r) => r.fulfill({ status, json: {} }), { times: 1 })
      await apply.click()
      await expect(page.getByTestId('jm-presets').getByRole('alert')).toBeVisible()
      await expect(page.getByTestId('narration-task-script')).toHaveValue('未保存的手稿')
      await page.keyboard.press('Escape')
      await openPresets(page)
    }
    const { account, workspaceId } = group
    await removeMember(h.context(), account.cookie, workspaceId, memberId)
    await apply.click()
    await cleared(page)
    await inviteMember(h.context(), account.cookie, workspaceId, 'preset-member@example.test', 'admin')
    await page.getByRole('button', { name: '重新检查权限' }).click()
    await openPresets(page)
  })
})

test('JM 资料 401 立即退出编辑，关闭抽屉也不能复活旧图', async ({ page }) => {
  await exercise(page, async () => {
    const apply = await openPresets(page)
    await page.route('**/bundles/bnd_*', (r) => r.fulfill({ status: 401, json: {} }), { times: 1 })
    await apply.click()
    await expect(page.getByRole('link', { name: '重新登录' })).toBeVisible()
    await page.keyboard.press('Escape')
    await cleared(page)
  })
})

test('JM 资料回执迟到时以当前账号为准，不向新账号留存旧选择', async ({ page }) => {
  await exercise(page, async (h, { group }, origin) => {
    const other = await createActiveAccount(h.context(), 'jm-other@example.test', '临时账号')
    await inviteMember(h.context(), group.account.cookie, group.workspaceId, other.email, 'member')
    const apply = await openPresets(page)
    await page.route(
      '**/bundles/bnd_*',
      async (route) => {
        const response = await route.fetch()
        expect(response.status()).toBe(200)
        await page.context().clearCookies()
        await login(page, origin, other.cookie)
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    await apply.click()
    await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
    await cleared(page)
  })
})

test('JM 资料仍可见时项目复核失败不留存，明确撤权后移除编辑区', async ({ page }) => {
  await exercise(page, async () => {
    const apply = await openPresets(page)
    for (const status of [503, 403]) {
      await page.route('**/jm/tasks', (r) => r.fulfill({ status, json: {} }), { times: 1 })
      await apply.click()
      if (status === 503) {
        await expect(page.getByTestId('jm-presets').getByRole('alert')).toBeVisible()
        await expect(page.getByTestId('narration-task-script')).toHaveValue('未保存的手稿')
      }
    }
    await cleared(page)
  })
})

test('JM 预设切宽与主题保留选择和手稿，无额外资料与授权请求', async ({ page }) => {
  const paths: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/workbench' || path.endsWith('/jm/tasks') || path.includes('/bundles'))
      paths.push(
        request.method() +
          ' ' +
          path
            .replace(/.*\/bundles/u, 'bundles')
            .replace(/bnd_[\da-f-]+/u, 'id')
            .replace(/.*\/jm\/tasks/u, 'tasks'),
      )
  })
  await exercise(page, async () => {
    await expect(page.locator('img[src*="/bundles/"]')).toHaveCount(2)
    await page.locator('img[src*="/bundles/"]').evaluateAll(async (nodes) => {
      await Promise.all(nodes.map((node) => (node as HTMLImageElement).decode()))
    })
    const apply = await openPresets(page)
    await expect(apply).toBeEnabled()
    const initial = paths.slice()
    for (const width of [390, 820, 1440]) {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height: 900 })
        await page.emulateMedia({ colorScheme })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await expect(apply).toBeEnabled()
        await expect(page.getByTestId('narration-task-script')).toHaveValue('未保存的手稿')
        await page.screenshot({
          path: test.info().outputPath(width + '-' + colorScheme + '.png'),
          animations: 'disabled',
        })
      }
    }
    console.log('preset requests', paths)
    expect(paths).toEqual(initial)
  })
})
