import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

function sample(files: ReturnType<typeof bundleFixture>) {
  const video = files.asset(
    syntheticVideo({ width: 320, height: 180, seconds: 4, color: 'teal' }),
    'clip',
    'shared',
    'video/mp4',
  )
  const scenes = ['清晨', '入夜'].map((heading) => ({ heading, body: '沿河行走', seconds: 2 }))
  const shots = [0, 60].map((start) => ({ start, end: start + 60, camera: '推近' }))
  return files.release([
    {
      ...bundleItem('walk', [video]),
      kind: 'ic-remake',
      title: '沿河漫步',
      payload: {
        referenceStatus: '目录原片仅供对照，摘要与工程记录不一致。',
        documents: {
          'canvas.json': { scenes, ratio: '16:9' },
          'remake-map.json': { fps: 30, frames: 120, shots, sound: { waveform: [0, 0.1, 0.4, 0.2, 0] } },
          'remake-review.json': { checked: true, score: 0.8, fileHash: video.sha256 },
        },
      },
    },
  ])
}

async function publish(page: Page, h: Harness, origin: string, release: string) {
  const admin = await harnessAdminSession({
    base: h.base,
    space: h.space,
    request: h.context().client.request,
  })
  await login(page, origin, admin.cookie)
  await page.goto(origin + '/admin/bundles')
  await page.getByLabel('批次摘要', { exact: true }).fill(release)
  for (const name of ['预检', '发布', '确认发布'])
    await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已发布')
}

async function verifyTiming(dialog: Locator) {
  const video = dialog.locator('video')
  await expect(dialog.getByRole('slider', { name: '逐镜时间轴' })).toBeVisible()
  await expect(dialog.getByLabel('工程记录波形')).toBeVisible()
  await expect(dialog.locator('nav canvas:visible')).toHaveCount(2)
  await dialog.getByRole('button', { name: /02.*入夜/ }).click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(2)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 0.5
  })
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('清晨')
  await expect(dialog.getByRole('button', { name: /02.*入夜/ }).locator('canvas')).toBeVisible()
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.currentTime = 1.8
    await v.play()
  })
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('入夜')
  await video.evaluate((v: HTMLVideoElement) => v.pause())
}

async function verifyDraft(page: Page, dialog: Locator, info: TestInfo) {
  const slider = dialog.getByRole('slider', { name: '逐镜时间轴' })
  await slider.press('Home')
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('清晨')
  await slider.press('End')
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/bundles')) reads.push(r.url())
  })
  await expect(dialog.locator('nav canvas:visible')).toHaveCount(2)
  for (const theme of ['light', 'dark'] as const)
    for (const width of [390, 768, 1440]) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 900 })
      await expect(dialog.getByRole('button', { name: /02.*灯火/ })).toHaveAttribute('aria-pressed', 'true')
      await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await dialog.evaluate((e) => (e.scrollTop = 0))
      await page.screenshot({ path: info.outputPath(theme + width + '.png') })
    }
  expect(reads).toEqual([])
  page.once('dialog', (prompt) => void prompt.dismiss())
  await page.keyboard.press('Escape')
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
}

test('IC-015 正式逐镜入口导入工程、编辑并重开副本，保留原映射且不调用模型', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    const release = sample(files)
    await withAssistant(
      page,
      async (h, origin) => {
        await publish(page, h, origin, release)
        const { group } = await h.scenario('remake')
        await login(page, origin, group.account.cookie)
        page.setDefaultTimeout(8000)
        const writes: string[] = []
        page.on('request', (r) => {
          if (r.method() === 'POST') writes.push(new URL(r.url()).pathname.split('/').at(-1)!)
        })
        await page.goto(origin + '/ic-015/remake')
        await expect(page.getByTestId('remake-workbench')).toBeVisible()
        await page.screenshot({ path: info.outputPath('entry.png') })
        const open = page.getByRole('button', { name: '导入工程', exact: true })
        await open.click({ timeout: 5000 })
        const dialog = page.getByRole('dialog', { name: '逐镜复刻工程' })
        await dialog.getByRole('button', { name: '沿河漫步' }).click()
        await expect(dialog.getByText(/摘要与工程记录不一致/)).toBeVisible()
        const second = dialog.getByRole('button', { name: /02.*入夜/ })
        await verifyTiming(dialog)
        await second.click()
        await dialog.getByRole('button', { name: '上一镜' }).click()
        await expect(dialog.getByLabel('镜头标题')).toHaveValue('清晨')
        await dialog.getByRole('button', { name: '下一镜' }).click()
        await dialog.getByRole('button', { name: '导入为可编辑副本' }).click()
        await expect(dialog.getByText(/已导入.*1/)).toBeVisible()
        await expect(second).toHaveAttribute('aria-pressed', 'true')
        await expect(dialog.locator('nav canvas:visible')).toHaveCount(2)
        await dialog.getByLabel('镜头标题').fill('灯火')
        await verifyDraft(page, dialog, info)
        await page.screenshot({ path: info.outputPath('draft.png') })
        await dialog.getByRole('button', { name: '保存副本' }).click()
        await expect(dialog.getByText(/已保存.*2/)).toBeVisible()
        await page.reload()
        await page.getByRole('button', { name: '最近工程', exact: true }).click()
        await expect(dialog.getByRole('heading', { level: 3 }).first()).toContainText('我的副本')
        await dialog.getByRole('button', { name: /沿河漫步.*副本/ }).click()
        await dialog.getByRole('button', { name: /02.*灯火/ }).click()
        await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
        await expect(dialog.getByText(/60.*120 帧/)).toBeVisible()
        await dialog.getByRole('button', { name: '沿河漫步', exact: true }).click()
        await expect(dialog.getByRole('button', { name: /02.*入夜/ })).toBeVisible()
        expect(h.modelSimulator.operations).toHaveLength(0)
        expect(writes).toEqual(['copy', 'save'])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})
