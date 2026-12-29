import { freeModelCost } from './support/studio-free-seed.mts'
import { test } from 'node:test'
import { chromium, expect, type Page, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  checkRevoked,
  checkViewer,
  draftAccess,
  seedStyleTemplates,
  sharedKey,
  sharedStyles,
} from './support/cy-012-style-sources.mts'
import { verifyWithdrawnRetry } from './support/cy-015-book-studio-batch-flow.mts'
import { checkSingles } from './support/cy-012-studio-reopen.mts'
import { runCreationFlow } from './support/cy-012-book-studio-creation-flow.mts'
import {
  type StudioWebStartOptions,
  type StudioWebServices,
  startStudioWebServices,
  openStudio,
  uploadPdf,
  uploadAudio,
  verifyFilmPlaying,
} from './support/cy-011-book-studio-flow.mts'

test(
  'CY-012 图书创作模式页面全流程：五种模式、1～30 款风格、历史片延续、自由创作确认与沙箱阻断及批量创作',
  { timeout: 600000 },
  (t) =>
    withStudio(
      async (page, services, blocked) => {
        const confirmations: number[] = []
        page.on('response', (response) => {
          if (
            response.request().method() === 'POST' &&
            /\/creation\/runs\/[^/]+\/confirm$/u.test(new URL(response.url()).pathname)
          ) {
            confirmations.push(response.status())
            t.diagnostic(`自由创作确认 HTTP ${response.status()}`)
          }
        })
        await runCreationFlow(page, services, blocked, { profileKey: 'free-default' })
        expect(confirmations).toEqual([200, 422, 200])
      },
      { free: freeModelCost() },
    ),
)

test('CY-010/012 同名书隔离、损坏 PDF 与同稿智能随机延续重开', { timeout: 215000 }, () =>
  withStudio(async (page, services) => {
    await openStudio(page, services)
    await checkSingles(page)
  }),
)

test('CY-015 随包原件撤架后补交拒绝，保留同批成功片与入工程结果', { timeout: 190000 }, async (t) => {
  const { bundleFixture } = await import('../../api/test/support/bundle-fixtures.mts')
  const files = bundleFixture()
  t.after(files.close)
  await withStudio(
    async (page, services) => {
      const withdraw = await publishStyle(files, services.apiBase)
      await verifyWithdrawnRetry(page, services, sharedKey, withdraw)
    },
    { apiEnv: { OPTISENSUS_BUNDLE_ROOT: files.root } },
  )
})

async function withStudio(
  run: (page: Page, services: StudioWebServices, blocked: string[]) => Promise<void>,
  options: StudioWebStartOptions = {},
) {
  const services = await startStudioWebServices(options)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
    await run(page, services, blocked)
    expect(blocked).toEqual([])
  } finally {
    await browser?.close().catch(() => undefined)
    await services.close()
  }
}

async function publishStyle(
  files: ReturnType<typeof import('../../api/test/support/bundle-fixtures.mts').bundleFixture>,
  apiBase: string,
) {
  const { bundleItem } = await import('../../api/test/support/bundle-fixtures.mts')
  const { permissionApiRequest } = await import('./support/permissions-web-api.mts')
  const release = files.release(
    [
      {
        ...bundleItem('OPUS-demo'),
        kind: 'cy-style',
        title: '漫画故事',
        payload: {
          kind: 'style',
          library: 'opus',
          family: '漫画',
          note: '故事分格',
          coverSource: 'source',
        },
      },
      ...sharedStyles(files),
    ],
    1,
    undefined,
    'cy',
  )
  const post = (path: string, body: object) =>
    permissionApiRequest(apiBase, '/v1/admin/bundles/' + path, {
      method: 'POST',
      body,
      admin: true,
    })
  const pre = await post('preflight', { release })
  expect(pre.status).toBe(200)
  expect(pre.body.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: sharedKey, status: 'shared' }),
      expect.objectContaining({ key: 'OPUS-demo', status: 'shared' }),
      expect.objectContaining({ key: 'OPUS-denied', status: 'held', reason: 'rights' }),
    ]),
  )
  expect((await post('publish', { release, digest: pre.body.digest, targetUserId: null })).status).toBe(201)
  return async () => expect((await post(release + '/withdraw', {})).status).toBe(200)
}

async function verifyLayoutSelection(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('creation-mode-pick').click()
  const layouts = by('creation-layout-filter')
  await expect(layouts.locator('option')).toHaveCount(21)
  await layouts.selectOption('档案索引')
  await by('creation-style-STY-04').click()
  await layouts.selectOption('手写批注')
  await by('creation-style-search').fill('STY-01')
  await expect(by('creation-style-STY-04')).toHaveCount(0)
  await by('creation-style-STY-01').click()
  await expect(by('creation-style-count')).toHaveText('已选 2/30')
  await by('creation-plan').click()
  await expect(by('creation-plan-request')).toContainText('["STY-04","STY-01"]')
  await by('creation-style-STY-01').click()
  await by('creation-style-search').fill('')
  await layouts.selectOption('档案索引')
  await expect(by('creation-style-STY-04')).toHaveAttribute('data-selected', 'true')
  await by('creation-style-picker').screenshot({ path: '.cache/cy-012-style/picker.png' })
  await by('creation-submit').click()
  const meta = by('book-studio-export-creation')
  await expect(meta).toHaveAttribute('data-style-id', 'STY-04', { timeout: 90000 })
  await expect(meta).toContainText('档案索引')
  await meta.screenshot({ path: '.cache/cy-012-style/export.png' })
  await by('creation-style-STY-04').click()
  await expect(by('creation-style-count')).toHaveText('已选 0/30')
  await page.getByRole('button', { name: '视觉参考', exact: true }).click()
  const panel = by('cy-style')
  await panel.getByText('随包风格', { exact: true }).click()
  await panel.getByRole('searchbox').fill('OPUS-demo')
  await panel.getByRole('button', { name: /漫画故事/ }).click()
  await panel.getByText('套用风格说明').click()
  await expect(by('book-visual-reference')).toContainText('漫画故事 · OPUS-demo')
}

async function verifyComicExport(page: Page) {
  const { STUDIO_SCRIPT } = await import('../../api/test/support/book-studio-fixture.mts')
  const by = (id: string) => page.getByTestId(id)
  const layouts = by('creation-layout-filter')
  const meta = by('book-studio-export-creation')
  // 在没有附加参考的另一稿上独立选用，避免把草稿的视觉融合误当成指定风格出片。
  await by('book-studio-idea').nth(1).getByTestId('book-studio-select-idea').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '0')
  await by('book-studio-script-input').fill(STUDIO_SCRIPT)
  await by('book-studio-save-draft').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await by('creation-mode-pick').click()
  await layouts.selectOption('漫画分镜')
  await by('creation-style-picker')
    .getByLabel('风格库', { exact: true })
    .selectOption('opus', { timeout: 5000 })
  await expect(by('creation-style-OPUS-demo')).toHaveCount(0)
  await expect(by('creation-style-OPUS-denied')).toHaveCount(0)
  await expect(by('creation-style-' + sharedKey)).toHaveCount(1)
  const option = page.locator('[data-testid^="creation-style-CY-"]')
  await expect(option).toHaveCount(1)
  await expect(option).toContainText('自建漫画故事')
  await expect(option).toContainText('漫画故事')
  await expect(by('creation-style-STY-04')).toHaveCount(0)
  await option.click()
  await by('creation-plan').click()
  await expect(by('creation-plan-request')).toContainText('CY-')
  await by('creation-style-picker').screenshot({ path: '.cache/cy-012-style/gallery.png' })
  await by('creation-submit').click()
  const comic = meta.filter({ hasText: '漫画故事' })
  await expect(comic).toHaveAttribute('data-style-id', /^CY-/u, { timeout: 60000 })
  await expect(comic).toContainText('漫画分镜')
  const card = by('book-studio-export').filter({ has: comic })
  await verifyFilmPlaying(card, '2', '2')
  await card.getByTestId('book-studio-film').screenshot({ path: '.cache/cy-012-style/playback.png' })
  await comic.screenshot({ path: '.cache/cy-012-style/comic.png' })
}

async function verifySharedExport(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const local = page.locator('[data-testid^="creation-style-CY-"]')
  await local.click()
  await expect(by('creation-style-count')).toHaveText('已选 0/30')
  const shared = by('creation-style-' + sharedKey)
  await shared.click()
  await expect(shared).toHaveAttribute('data-selected', 'true')
  await expect(by('creation-style-count')).toHaveText('已选 1/30')
  await by('creation-plan').click()
  await expect(by('creation-plan-request')).toContainText('["OPUS-with-source"]')
  await by('creation-submit').click()
  const meta = by('book-studio-export-creation').filter({ hasText: '随包分格漫画' })
  await expect(meta).toHaveAttribute('data-style-id', sharedKey, { timeout: 60000 })
  await expect(meta).toContainText('漫画分镜')
  const card = by('book-studio-export').filter({ has: meta })
  await verifyFilmPlaying(card, '2', '2')
  await card.screenshot({ path: '.cache/cy-012-style/shared.png' })
  await page.reload()
  await expect(meta).toHaveAttribute('data-style-id', sharedKey)
  await verifyFilmPlaying(card, '2', '2')
}

async function verifyAfterWithdrawal(page: Page) {
  await page.reload()
  await page.getByTestId('creation-mode-pick').click()
  await expect(page.getByTestId('creation-style-STY-04')).toBeVisible()
  await expect(page.getByTestId('creation-style-' + sharedKey)).toHaveCount(0)
  await expect(page.locator('[data-testid^="creation-style-CY-"]')).toHaveCount(1)
  const cards = page.getByTestId('book-studio-export')
  await expect(cards).toHaveCount(2)
  const local = page.getByTestId('book-studio-export-creation').filter({ hasText: '自建漫画故事' })
  await expect(local).toHaveAttribute('data-style-id', /^CY-/u)
  const shared = page.getByTestId('book-studio-export-creation').filter({ hasText: '随包分格漫画' })
  await expect(shared).toHaveAttribute('data-style-id', sharedKey)
  await verifyFilmPlaying(cards.filter({ has: shared }), '2', '2')
  await page.locator('[data-testid="book-studio-draft-tab"][data-active="false"]').click()
  await expect(cards).toHaveCount(1)
  await expect(page.getByTestId('book-studio-export-creation')).toHaveAttribute('data-style-id', 'STY-04')
}

test('CY-012 筛选版式保留选择顺序并按指定布局实际出片', { timeout: 170000 }, async (t) => {
  const { bundleFixture } = await import('../../api/test/support/bundle-fixtures.mts')
  const files = bundleFixture()
  t.after(files.close)
  const { STUDIO_SCRIPT } = await import('../../api/test/support/book-studio-fixture.mts')
  const services = await startStudioWebServices({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: files.root } })
  let browser: Browser | undefined
  try {
    const withdraw = await publishStyle(files, services.apiBase)
    browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } })
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
    await openStudio(page, services)
    const owner = await seedStyleTemplates(page, services)
    await uploadPdf(page)
    const by = (id: string) => page.getByTestId(id)
    await by('book-studio-generate-ideas').click()
    await by('book-studio-idea').first().getByTestId('book-studio-select-idea').click()
    await by('book-studio-script-input').fill(STUDIO_SCRIPT)
    await by('book-studio-save-draft').click()
    await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '1')
    await uploadAudio(page)
    await verifyLayoutSelection(page)
    await verifyComicExport(page)
    const access = await draftAccess(page, owner)
    await access.reject('OPUS-demo')
    await access.reject('OPUS-denied')
    await verifySharedExport(page)
    await checkViewer(page, access)
    await withdraw()
    await access.reject(sharedKey)
    await verifyAfterWithdrawal(page)
    await checkRevoked(page, access)
    expect(blocked).toEqual([])
  } finally {
    await browser?.close()
    await services.close()
  }
})
