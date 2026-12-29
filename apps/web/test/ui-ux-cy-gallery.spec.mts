import { test, expect, type Page } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import { syntheticNarratedVideo } from '../../api/test/support/sound-http-fixtures.mts'
import { startEditorRuntime, closeParts, generateReplacementPng } from './support/editor-web-infra.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  createProject,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.setTimeout(180000)
test.use({ actionTimeout: 10000, trace: 'off' })
const shared = process.env.CY_GALLERY_SHARED
const evidence = '../../.cache/ux-cy-gallery/' + (shared ? 'shared' : 'synthetic') + '/'
async function pack(files: ReturnType<typeof bundleFixture>) {
  if (shared)
    return {
      root: shared,
      release: '5295941241787c960bfda21909cbef098385c7247af38aebc528945dfbc8fa52',
      count: 1407,
    }
  const poster = files.asset(await generateReplacementPng(), 'poster')
  const clip = files.asset(syntheticNarratedVideo(), 'preview', 'shared', 'video/mp4')
  const items = ['OPUS-001', 'SHOWREEL-art-deco'].map((key, i) => ({
    ...bundleItem(key, [poster, clip]),
    title: i ? '装饰艺术' : '扁平矢量科普',
    kind: 'cy-style',
    payload: {
      library: i ? 'showreel' : 'opus',
      kind: 'style',
      family: '科普',
      note: '合成短片',
      coverSource: 'source',
      previewSource: i ? 'adapted' : 'native',
      referenceAllowed: !i,
    },
  }))
  return { root: files.root, release: files.release(items, 1, undefined, 'cy'), count: items.length }
}

async function seed(base: string, release: string, count: number) {
  const email = 'gallery-user@example.test'
  const { cookie } = await createSessionAccount(base, email, '图鉴测试')
  const workspaceId = await createWorkspace(base, email, '创作室')
  await grantEntitlement(base, cookie, workspaceId, 'cy')
  const { id } = await createProject(base, cookie, workspaceId, 'cy', '短片研究')
  await createProject(base, cookie, workspaceId, 'cy', '另一工程')
  const post = (action: string, body: object) =>
    permissionApiRequest(base, '/v1/admin/bundles/' + action, { method: 'POST', body, admin: true })
  const pre = await post('preflight', { release })
  expect(pre.status, pre.text.slice(0, 250)).toBe(200)
  expect(pre.body.counts).toMatchObject({ shared: count, failed: 0 })
  const ok = await post('publish', { release, digest: pre.body.digest, targetUserId: null })
  expect(ok.status, ok.text.slice(0, 220)).toBe(201)
  return { cookie, id, workspaceId, withdraw: () => post(release + '/withdraw', {}) }
}
async function shots(page: Page, name: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: evidence + name + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}
async function browse(page: Page, count: number) {
  const gallery = page.getByTestId('cy-style')
  const script = page.getByLabel('口播文案')
  await script.fill('保留原片旁白')
  await page.evaluate(() => window.scrollTo(0, 0))
  await shots(page, 'entry')
  await page.getByRole('button', { name: '从图鉴选参考片' }).click()
  await expect(gallery.getByRole('searchbox')).toBeVisible()
  await expect(gallery).toContainText(count + ' 项')
  const grid = gallery.getByTestId('style-grid')
  await expect(grid.getByRole('button')).toHaveCount(Math.min(24, count))
  await expect
    .poll(() =>
      grid
        .locator('img')
        .first()
        .evaluate((n: HTMLImageElement) => n.naturalWidth),
    )
    .toBeGreaterThan(0)
  await shots(page, 'grid')
  if (shared) {
    await gallery.getByRole('button', { name: '显示更多' }).click()
    await expect(grid.getByRole('button')).toHaveCount(48)
    await gallery.getByLabel('图鉴页码').selectOption('59')
    await expect(grid.getByRole('button')).toHaveCount(15)
    await gallery.getByLabel('编号分组').selectOption('OPUS')
    await expect(gallery).toContainText('88 项')
    await gallery.getByLabel('编号分组').selectOption('')
  }
  const search = gallery.getByRole('searchbox')
  await search.fill('不存在的风格')
  await expect(gallery).toContainText('没有匹配')
  await search.fill('showreel-art-deco')
  await gallery.getByRole('button', { name: /装饰艺术/u }).click()
  await expect(gallery).toContainText('仅演示')
  await expect(gallery.getByRole('button', { name: '用样片作参考' })).toHaveCount(0)
  await search.fill('ＯＰＵＳ-001 科普')
  await gallery
    .getByRole('button', { name: /扁平矢量科普/u })
    .first()
    .click()
  await expect(gallery.getByRole('img')).toHaveCount(1)
  await expect(gallery.getByRole('button', { name: '用样片作参考' })).toBeEnabled()
  await page.keyboard.press('Escape')
  const chosen = grid.getByRole('button', { name: /扁平矢量科普/u }).first()
  await expect(chosen).toBeFocused()
  await chosen.click()
  await expect(gallery.getByRole('button', { name: '用样片作参考' })).toBeEnabled()
  await inspectSample(page)
}
async function inspectSample(page: Page) {
  const gallery = page.getByTestId('cy-style')
  const search = gallery.getByRole('searchbox')
  const preview = gallery.locator('video')
  await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
  await preview.evaluate((v: HTMLVideoElement) => v.setAttribute('data-reflow', 'original'))
  const requests: string[] = []
  const track = (r: { url: () => string }) => requests.push(r.url())
  page.on('request', track)
  await shots(page, 'detail')
  page.off('request', track)
  await expect(preview).toHaveAttribute('data-reflow', 'original')
  expect(requests.filter((url) => url.includes('/bundles/') && !url.includes('/media/'))).toEqual([])
  await preview.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true
    await v.play()
  })
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    }),
  )
  await gallery.getByRole('button', { name: '复制编号' }).click()
  await expect(gallery.getByLabel('手动复制编号')).toHaveValue('OPUS-001')
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (v: string) => {
          document.body.dataset.copied = v
          return Promise.resolve()
        },
      },
    }),
  )
  await gallery.getByRole('button', { name: '复制失败' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'OPUS-001')
  await expect(gallery.getByText('已复制')).toBeVisible()
  await page.getByRole('button', { name: '关闭图鉴' }).click()
  await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await expect(page.getByRole('button', { name: '从图鉴选参考片' })).toBeFocused()
  await page.getByRole('button', { name: '从图鉴选参考片' }).click()
  await expect(search).toHaveValue('ＯＰＵＳ-001 科普')
}
async function useSample(page: Page) {
  const gallery = page.getByTestId('cy-style')
  const vision = page.getByTestId('reference-vision')
  const choice = vision.getByLabel('参考视频')
  await gallery.getByRole('button', { name: '用样片作参考' }).click()
  await expect(choice).toHaveValue(/.+:.+/u, { timeout: 20000 })
  const asset = await choice.inputValue()
  await expect(page.getByTestId('reference-asset-select')).toHaveValue(asset)
  await expect(vision.getByLabel('口播文案')).toHaveValue('保留原片旁白')
  await expect(vision.getByRole('checkbox')).not.toBeChecked()
  await expect(vision).toContainText('扁平矢量科普')
  await expect
    .poll(() => vision.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBeGreaterThan(0)
  await vision.locator('video').evaluate(async (v: HTMLVideoElement) => {
    v.muted = true
    await v.play()
  })
  await expect
    .poll(() => vision.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await vision.locator('video').evaluate((v: HTMLVideoElement) => v.pause())
  await shots(page, 'applied')
  await page.getByRole('button', { name: '从图鉴选参考片' }).click()
  await gallery.getByRole('button', { name: '用样片作参考' }).click()
  await expect(gallery).toBeHidden()
  await expect(choice).toHaveValue(asset)
  await page.reload()
  await expect(choice).toHaveValue(asset)
  await expect(vision).toContainText('扁平矢量科普')
  await expect(vision.getByRole('checkbox')).not.toBeChecked()
  await expect(page.getByTestId('reference-asset-select')).toHaveValue(asset)
}
async function saveAndReopen(page: Page, project: string, writes: string[], workspaceId: string) {
  const panel = page.getByTestId('cy-style')
  await panel.getByRole('button', { name: '另存为图鉴模板' }).click()
  await expect(panel.getByRole('status')).toContainText('已另存')
  const template = page.getByTestId('gallery-template')
  await expect(template).toHaveCount(1)
  const id = await template.getAttribute('data-template-id')
  expect(id).toBeTruthy()
  await page.goto(project)
  await page.getByTestId('style-gallery-section').locator('summary').first().click()
  await expect(template).toBeVisible()
  await expect(template).toHaveAttribute('data-template-id', id!)
  await expect(template).toHaveAttribute('data-version', '1')
  await expect(template).toContainText('扁平矢量科普')
  await template.screenshot({ path: evidence + 'template-reopened.png' })
  expect(writes).toEqual(['/api/workbench/workspaces/' + workspaceId + '/workbenches/cy/gallery/templates'])
  writes.length = 0
  await page.goto(project + '&gallery&style=OPUS-001')
  await expect(panel.getByRole('button', { name: '用样片作参考' })).toBeEnabled()
}
test('CY-DATA 图鉴选片进入同一项目，保持草稿、重开原版素材且不发单', async ({ page }) => {
  const files = bundleFixture()
  const config = await pack(files)
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'uxgallery',
    extraEnv: { OPTISENSUS_BUNDLE_ROOT: config.root },
  })
  try {
    const s = await seed(runtime.api.base, config.release, config.count)
    const blocked: string[] = [],
      writes: string[] = []
    await blockExternal(
      page,
      runtime.web.base,
      blocked,
      [runtime.platform.url, runtime.gateway.url, runtime.simulator.url].map((u) => new URL(u).origin),
    )
    await login(page, runtime.web.base, s.cookie)
    page.on('request', (r) => {
      if (r.method() !== 'POST') return
      const path = new URL(r.url()).pathname
      if (
        path.startsWith(
          '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.id + '/assets/',
        ) &&
        /\/versions\/[^/]+\/read-grants$/u.test(path)
      )
        return
      writes.push(path)
    })
    await page.goto(
      runtime.web.base +
        '/workbench/cy/projects/' +
        s.id +
        '/reference-proposals?workspaceId=' +
        s.workspaceId,
    )
    await browse(page, config.count)
    await useSample(page)
    const project = page.url()
    await page.goto(project + '&gallery&style=ＯＰＵＳ-001')
    const panel = page.getByTestId('cy-style')
    await expect(panel.getByRole('button', { name: '用样片作参考' })).toBeEnabled()
    const link = await panel.getByRole('link', { name: /在代码动画中使用/u }).getAttribute('href')
    expect(link).toContain('/projects/' + s.id + '/animation?')
    expect(writes.filter((p) => !p.includes('/assets/'))).toEqual([])
    expect(writes.filter((p) => p.endsWith('/uploads'))).toHaveLength(1)
    expect(writes.every((p) => p.includes('/projects/' + s.id + '/'))).toBe(true)
    writes.length = 0
    await saveAndReopen(page, project, writes, s.workspaceId)
    expect((await s.withdraw()).status).toBe(200)
    await unavailable(page, project, writes)
    expect(blocked).toEqual([])
  } finally {
    await closeParts(runtime)
    files.close()
  }
})

async function unavailable(page: Page, project: string, writes: string[]) {
  const panel = page.getByTestId('cy-style')
  await panel.getByRole('button', { name: '用样片作参考' }).click()
  await expect(panel.getByRole('status')).not.toBeEmpty()
  await expect(panel.getByRole('button', { name: '用样片作参考' })).toHaveCount(0)
  await page.goto(project)
  const study = page.getByTestId('reference-vision')
  await expect(study).toContainText('上次的图鉴样片已不可用')
  await expect(study.getByLabel('参考视频')).toHaveValue('')
  await expect(page.getByTestId('reference-asset-select')).toHaveValue('')
  await expect(study.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('button', { name: '从图鉴选参考片' }).click()
  await expect(panel.getByRole('status')).toContainText('暂无已发布资料')
  await expect(panel.getByRole('button', { name: /用样片作参考|另存为图鉴模板/u })).toHaveCount(0)
  await page.screenshot({ path: evidence + 'withdrawn.png' })
  expect(writes).toEqual([])
}
