import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { withUpstream, type Observation } from './support/route-upstream.mts'
import { clipValue, entryValue, taskValue, templateCore } from './support/gallery-responses.mts'

const workspace = { id: 'ws', name: '合成工作空间' }
const projects = ['甲', '乙'].map((name, index) => ({
  id: 'prj-' + (index + 1),
  name: '合成项目' + name,
  version: 1,
  updatedAt: '2026-12-24T08:00:00Z',
  canWrite: true,
}))
const cy = {
  workbench: 'cy',
  label: 'CY',
  canWrite: true,
  projects,
  role: 'member',
  entitlementId: 'ent-cy',
  canConfigure: true,
  canManageMembers: false,
}
const template = { ...templateCore(), status: 'active', latestVersion: 1 }
function ok(data: object) {
  return { status: 200, body: JSON.stringify({ status: 'ok', ...data }) }
}

function reply({ url = '' }: Observation) {
  if (url === '/v1/workbench/workbenches')
    return ok({ workspaces: [{ ...workspace, role: 'member', workbenches: [cy] }] })
  if (url === '/v1/workbench/workspaces/ws/workbenches/cy/projects') return ok({ workspace, ...cy })
  if (url.endsWith('/gallery/entries')) return ok({ entries: [entryValue()] })
  if (url.includes('/gallery/templates?')) return ok({ templates: [template] })
  return projectReply(url)
}

function projectReply(url: string) {
  const projectId = url.includes('/prj-2/') ? 'prj-2' : 'prj-1'
  if (url.endsWith('/history-clips'))
    return ok({
      clips: [
        clipValue({
          projectId,
          clipId: projectId + '-clip',
          title: projectId === 'prj-1' ? '甲成片' : '乙成片',
        }),
      ],
    })
  if (url.endsWith('/tasks'))
    return ok({
      tasks:
        projectId === 'prj-1'
          ? [{ ...taskValue(), templateId: 'tpl-1', templateName: '合成模板', templateVersion: 1 }]
          : [],
    })
  return { status: 404, body: '{}' }
}

async function withGallery(
  page: Page,
  run: (base: string) => Promise<void>,
  beforeOpen?: () => Promise<void>,
) {
  await withUpstream(reply, async (api) => {
    const web = await startOnFreePort({
      args: [webEntry],
      cwd: webDir,
      env: (port) => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: api,
        OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:' + port,
      }),
      health: (port) => 'http://127.0.0.1:' + port + '/api/health',
      label: 'CY-009',
    })
    const origin = 'http://127.0.0.1:' + web.port
    const blocked: string[] = []
    try {
      await blockExternal(page, origin, blocked)
      await page
        .context()
        .addCookies([{ name: 'better-auth.session_token', value: 'synthetic', url: origin }])
      await page.goto(origin + '/workbench/cy/projects/prj-1/reference-proposals?workspaceId=ws')
      const section = page.getByTestId('style-gallery-section')
      await expect(section).toBeVisible()
      await beforeOpen?.()
      if (!(await section.evaluate((element) => element.hasAttribute('open')))) {
        await section.locator(':scope > summary').click()
      }
      await expect(page.getByTestId('gallery-task-item-source-1')).toHaveValue('prj-1-clip')
      await run(origin + '/api/workbench/workspaces/ws/workbenches/cy/gallery')
      expect(blocked).toEqual([])
    } finally {
      await web.running.stop()
    }
  })
}

async function delayResponse(page: Page, path: string, data: object) {
  let release!: () => void
  const pending = new Promise<void>((resolvePending) => {
    release = resolvePending
  })
  await page.route(
    path,
    async (route) => {
      await pending
      await route.fulfill({ json: { status: 'ok', ...data } })
    },
    { times: 1 },
  )
  return release
}

test('CY-009 甲项目回读未完成时切换到乙，返回甲后旧回读不覆盖新选择', async ({ page }) => {
  await withGallery(page, async (base) => {
    const field = (name: string) => page.getByTestId('gallery-' + name)
    const path = base + '/projects/prj-1/tasks/gts-1'
    const release = await delayResponse(page, path, { task: taskValue() })
    await field('template-name').fill('工作台草稿')
    await field('task-title').fill('甲草稿')
    await field('task-item-label-1').fill('甲标签')
    const requested = page.waitForRequest(path)
    await field('task-open').click()
    await requested
    await field('project-select').selectOption('prj-2')
    await expect(field('task-item-source-1')).toHaveValue('prj-2-clip')
    await expect(field('task-title')).toHaveValue('')
    await expect(field('task-item-label-1')).toHaveValue('历史成片')
    await expect(field('task-title')).toBeEnabled({ timeout: 500 })
    await expect(field('template-name')).toHaveValue('工作台草稿')
    await expect(field('task')).toHaveCount(0)
    await expect(field('project-select')).toHaveValue('prj-2')
    await field('panel').screenshot({ path: resolve(root, '.cache/cy009/project-b.png') })
    await field('project-select').selectOption('prj-1')
    await expect(field('task')).toHaveCount(1)
    const response = page.waitForResponse(path)
    release()
    await (await response).finished()
    await page.waitForLoadState('networkidle')
    await expect(field('task-detail')).toHaveCount(0)
    await page.route(path, (route) => route.fulfill({ json: { status: 'ok', task: taskValue() } }))
    await field('task-open').click()
    await expect(field('task-detail')).toHaveAttribute('data-task-id', 'gts-1')
  })
})

test('CY-009 删除所选成片后须重选，工作台模板更新跨项目生效', async ({ page }) => {
  await withGallery(page, async (base) => {
    const field = (name: string) => page.getByTestId('gallery-' + name)
    const source = field('task-item-source-1')
    await field('task-title').fill('甲草稿')
    await expect(field('task-create')).toBeEnabled()
    await page.route(base + '/projects/prj-1/history-clips/prj-1-clip/delete', (route) =>
      route.fulfill({
        json: {
          status: 'ok',
          clip: clipValue({
            clipId: 'prj-1-clip',
            title: '甲成片',
            status: 'deleted',
            referenceAllowed: false,
          }),
        },
      }),
    )
    await field('clip-delete').click()
    await expect(field('clip-restore')).toBeVisible()
    await expect(source).toHaveValue('', { timeout: 1000 })
    await expect(field('task-create')).toBeDisabled()
    const update = base + '/templates/tpl-1/update'
    const release = await delayResponse(page, update, {
      template: { ...template, version: 2, latestVersion: 2 },
    })
    const requested = page.waitForRequest(update)
    await field('template-update').click()
    await requested
    await field('project-select').selectOption('prj-2')
    await expect(source).toHaveValue('prj-2-clip')
    await field('task-title').fill('乙任务')
    await expect(field('template-update')).toBeDisabled()
    release()
    await expect(field('task-template-version')).toContainText('模板版本 2')
    await expect(field('template-update')).toBeEnabled()
    await field('task-form').screenshot({ path: resolve(root, '.cache/cy009/template-v2.png') })
    const create = base + '/projects/prj-2/tasks'
    await page.route(create, (route) => route.fulfill({ status: 409, json: { message: '合成任务被拒绝' } }))
    const sent = page.waitForRequest((r) => r.url() === create && r.method() === 'POST')
    await field('task-create').click()
    expect((await sent).postDataJSON()).toMatchObject({
      title: '乙任务',
      templateId: 'tpl-1',
      templateVersion: 2,
      items: [
        { binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } },
        { binding: { kind: 'history-footage', clipId: 'prj-2-clip' } },
      ],
    })
    const notice = field('notice').filter({ hasText: '合成任务被拒绝' })
    await expect(notice).toBeVisible()
    await expect(notice).toHaveCSS('margin-top', '12px')
    await expect(notice).toHaveCSS('padding-top', '10px')
    await expect(notice).toHaveCSS('font-size', '13px')
  })
})

test('CY-009 乙成片加载失败不沿用甲来源，甲创建晚到不解除乙的提交锁', async ({ page }) => {
  await withGallery(page, async (base) => {
    const field = (name: string) => page.getByTestId('gallery-' + name)
    const first = base + '/projects/prj-1/tasks'
    const second = base + '/projects/prj-2/tasks'
    const releaseFirst = await delayResponse(page, first, { task: taskValue() })
    await field('task-title').fill('混批任务')
    const requested = page.waitForRequest(first)
    await field('task-create').click()
    await requested
    await page.route(base + '/projects/prj-2/history-clips', (route) =>
      route.fulfill({ status: 503, json: { message: '乙成片暂不可用' } }),
    )
    await field('project-select').selectOption('prj-2')
    await expect(field('notice')).toContainText('乙成片暂不可用')
    await expect(field('clip')).toHaveCount(0)
    await expect(field('task-item-source-1')).toHaveValue('')
    await field('task-title').fill('乙独立任务')
    await expect(field('task-create')).toBeDisabled()
    await field('task-item-kind-1').selectOption('none')
    const releaseSecond = await delayResponse(page, second, {
      task: {
        ...taskValue(),
        title: '乙独立任务',
        projectId: 'prj-2',
        taskId: 'gts-2',
        items: [
          taskValue().items[0],
          { position: 1, itemKey: 'item-2', label: '历史成片', binding: { kind: 'none' } },
        ],
      },
    })
    const sent = page.waitForRequest(second)
    await field('task-create').click()
    await sent
    const response = page.waitForResponse(first)
    releaseFirst()
    await (await response).finished()
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    await expect(field('task-create')).toBeDisabled()
    await expect(field('task')).toHaveCount(0)
    await expect(field('task-detail')).toHaveCount(0)
    await expect(field('notice')).toHaveCount(0)
    releaseSecond()
    await expect(field('task-detail')).toHaveAttribute('data-task-id', 'gts-2')
    await expect(field('task')).toHaveCount(1)
    await expect(field('task-create')).toBeEnabled()
  })
})

test('CY-009 · 管理区按需读取，查找和切换视图保留草稿且不发请求', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/gallery/'))
      calls.push(r.method() + ' ' + new URL(r.url()).pathname.split('/').pop())
  })
  await withGallery(
    page,
    async () => {
      const expected = ['GET entries', 'GET history-clips', 'GET tasks', 'GET templates']
      expect([...calls].sort()).toEqual(expected)
      const draft = page.getByTestId('gallery-template-name')
      await draft.fill('未保存名称')
      const query = page.getByTestId('gallery-search-input')
      await query.fill('无匹配')
      await expect(page.getByTestId('gallery-entries-empty')).toBeVisible()
      await query.fill('opus-001')
      const entry = page.getByTestId('gallery-entry')
      await expect(entry.getByTestId('gallery-entry-auth')).toBeVisible()
      await expect(entry.locator('code')).toHaveCount(0)
      await entry.locator('summary').press('Enter')
      await expect(entry.locator('code')).toHaveText('OPUS-001')
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await entry.getByRole('button', { name: '复制条目编号' }).press('Enter')
      await expect(entry.getByRole('status')).toHaveText('已复制')
      await page.getByRole('button', { name: '网格视图' }).press('Space')
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.getByRole('button', { name: '列表视图' })).toBeFocused()
      await expect(entry.locator('code')).toBeVisible()
      await expect(draft).toHaveValue('未保存名称')
      expect([...calls].sort()).toEqual(expected)
    },
    async () => {
      await page.waitForLoadState('load')
      expect(calls).toEqual([])
    },
  )
})
