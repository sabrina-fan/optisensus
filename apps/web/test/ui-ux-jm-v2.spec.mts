import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function capture(page: Page, state: string) {
  for (const width of [390, 768, 1440]) {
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
      await expect(page.getByTestId('narration-task-script')).toBeInViewport()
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
