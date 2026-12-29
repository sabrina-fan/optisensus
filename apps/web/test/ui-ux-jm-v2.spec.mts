import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function capture(page: Page, state: string, writing = true) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(async () => {
        window.scrollTo(0, 0)
        await document.fonts.ready
        await Promise.all(
          Array.from(document.images)
            .filter((img) => img.width && img.getBoundingClientRect().top < innerHeight)
            .map((img) => img.decode()),
        )
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      await page.screenshot({
        path: test.info().outputPath(state + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      if (writing) await expect(page.getByTestId('narration-task-script')).toBeInViewport()
      const back = page.getByTestId('back-to-workbench')
      expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  }
}

test('JM 制作台 · 两种草稿直达与已保存任务互不覆盖', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const sc = await h.scenario('jm-style', 'jm')
    await login(page, origin, sc.group.account.cookie)
    const url =
      origin + '/workbench/jm/projects/' + sc.project.id + '/narration?workspaceId=' + sc.group.workspaceId
    const posts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/tasks')) posts.push(request.url())
    })
    await page.goto(url + '&kind=tour')
    await expect(page.getByTestId('narration-task-empty')).toBeVisible()
    await expect(page.getByTestId('narration-loading')).toHaveCount(0)
    await capture(page, 'empty')
    await expect(page.getByRole('radio', { name: '场景带看' })).toBeChecked()
    const script = page.getByTestId('narration-task-script')
    await script.fill('先从庭院走到客厅')
    await page.getByRole('button', { name: '新建口播' }).press('Enter')
    await expect(script).toBeFocused()
    await expect(script).toHaveValue('')
    await script.fill('第一段台词\n清晨的海湾')
    await page.getByRole('button', { name: '新建带看' }).click()
    await expect(script).toHaveValue('先从庭院走到客厅')
    await page.getByTestId('narration-task-new').click()
    await expect(script).toHaveValue('第一段台词\n清晨的海湾')
    await page.getByRole('button', { name: '预览第 2 段' }).click()
    await expect(page.getByTestId('jm-preview-line')).toHaveText('清晨的海湾')
    await capture(page, 'writing')
    expect(posts).toEqual([])
    await page.getByTestId('narration-task-name').fill('海边')
    await page.getByTestId('narration-task-save').click()
    const item = page.getByTestId('narration-task-item').filter({ hasText: '海边' })
    await expect(item).toHaveAttribute('aria-current', 'true')
    const id = await item.getAttribute('data-task-id')
    await page.goto(url + '&kind=tour&taskId=' + id)
    await expect(item).toHaveAttribute('aria-current', 'true')
    await expect(script).toHaveValue('第一段台词\n清晨的海湾')
    expect(posts).toHaveLength(1)
  })
})

async function resizeRail(page: Page) {
  const rail = page.getByRole('separator', { name: /任务侧栏/ })
  const initial = Number(await rail.getAttribute('aria-valuenow'))
  const rect = await rail.boundingBox()
  const x = rect!.x + rect!.width / 2
  const y = rect!.y + rect!.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 25, y)
  await expect(rail).toHaveAttribute('aria-valuenow', String(initial + 25))
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(rail).toHaveAttribute('aria-valuenow', String(initial))
  await rail.press('ArrowRight')
  await expect(rail).toHaveAttribute('aria-valuenow', String(initial + 10))
  await rail.press('ArrowLeft')
}

test('JM 制作台 · 图库示意加载后键盘直达服装，切换尺寸和拖动取消保留稿件', async ({ page }) => {
  const files = bundleFixture()
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const sc = await h.scenario('jm-style', 'jm')
        const owner = sc.group.account.userId
        const release = execFileSync(
          'python3',
          ['-B', '-m', 'tools.bundle_release.test_jm', files.root, owner, '1'],
          { cwd: resolve('../..'), encoding: 'utf8', timeout: 10000 },
        ).trim()
        const admin = (name: string, body: object) =>
          flowAdminRequest(h.context(), '/v1/admin/bundles/' + name, { method: 'POST', body })
        const preview = await admin('preflight', { release })
        expect(preview.status).toBe(200)
        const { digest } = preview.body as { digest: string }
        expect((await admin('publish', { release, digest, targetUserId: owner })).status).toBe(201)
        await login(page, origin, sc.group.account.cookie)
        await page.goto(
          origin +
            '/workbench/jm/projects/' +
            sc.project.id +
            '/narration?workspaceId=' +
            sc.group.workspaceId +
            '&kind=narration',
        )
        const shelf = page.getByRole('region', { name: '画面素材' })
        await expect(shelf.locator('img')).toHaveCount(2)
        await expect(page.getByTestId('narration-loading')).toHaveCount(0)
        await capture(page, 'gallery')
        const script = page.getByTestId('narration-task-script')
        await script.fill('沿石阶上山，穿过花园。')
        await resizeRail(page)
        const wardrobe = shelf.getByRole('button', { name: '服装图库' })
        await wardrobe.press('Enter')
        await expect(page.getByRole('button', { name: '服装', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        )
        await expect(page.getByRole('button', { name: '蓝外套', exact: true })).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(wardrobe).toBeFocused()
        await expect(script).toHaveValue('沿石阶上山，穿过花园。')
        expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('JM 窄屏长稿 · 删空中断试读，粘贴新稿不自动播放', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const sc = await h.scenario('jm-style', 'jm')
    await login(page, origin, sc.group.account.cookie)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(
      origin + '/workbench/jm/projects/' + sc.project.id + '/narration?workspaceId=' + sc.group.workspaceId,
    )
    const script = page.getByTestId('narration-task-script')
    await expect(page.getByTestId('narration-loading')).toHaveCount(0)
    await script.fill('清晨\n' + '穿过薄雾，走近SeasideStudio2026。'.repeat(30))
    await page.getByRole('button', { name: '预览第 2 段' }).click()
    const stage = page.getByRole('region', { name: '分镜预览' })
    const play = stage.getByRole('button', { name: '播放分镜台词' })
    await play.click()
    await expect(stage.getByRole('button', { name: '暂停分镜台词' })).toBeVisible()
    await script.fill('')
    await expect(stage).toBeHidden()
    await script.fill('新的片段\n暂不播放')
    await expect(play).toBeVisible({ timeout: 750 })
    await expect(stage).toContainText('第 1 段')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
  })
})

test('JM 只读 · 空项目可返回，已有任务可直达，禁用创建不占首屏', async ({ page }) => {
  const s = await startNarrationWebServices({ screenshotDir: test.info().outputDir })
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const url =
      s.webBase + '/workbench/jm/projects/' + s.projectId + '/narration?workspaceId=' + s.workspaceId
    await loginNarration(page, s, s.viewerEmail)
    await page.goto(url + '&kind=tour')
    await waitNarrationPage(page, s, false)
    await expect(page.getByTestId('narration-task-empty')).toBeVisible()
    await capture(page, 'viewer', false)
    const back = page.getByTestId('back-to-workbench')
    await expect(back).toHaveAttribute('href', '/workbench/jm?workspaceId=' + s.workspaceId)
    expect.soft((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect.soft(page.getByTestId('narration-task-new')).toBeHidden({ timeout: 500 })
    await expect.soft(page.getByTestId('narration-task-script')).toBeHidden({ timeout: 500 })
    await expect.soft(page.getByText('项目里还没有任务')).toBeVisible({ timeout: 500 })
    await page.context().clearCookies()
    await loginNarration(page, s)
    await page.goto(url)
    await waitNarrationPage(page, s, true)
    await page.getByTestId('narration-task-name').fill('海边')
    await page.getByTestId('narration-task-script').fill('清早出发。')
    await page.getByTestId('narration-task-save').click()
    const item = page.getByTestId('narration-task-item')
    await expect(item).toHaveAttribute('aria-current', 'true')
    const id = await item.getAttribute('data-task-id')
    await page.context().clearCookies()
    await loginNarration(page, s, s.viewerEmail)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && r.url().includes('/jm/tasks')) writes.push(r.url())
    })
    await page.goto(url)
    await waitNarrationPage(page, s, false)
    await expect(item).toBeInViewport()
    await page.goto(url + '&taskId=' + id)
    await expect(item).toHaveAttribute('aria-current', 'true')
    await expect(page.getByTestId('narration-task-script')).toHaveValue('清早出发。')
    await expect(page.getByTestId('narration-task-save')).toBeDisabled()
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
