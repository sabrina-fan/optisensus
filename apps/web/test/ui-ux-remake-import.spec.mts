import { expect, test, type Locator, type Page } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

function sample(files: ReturnType<typeof bundleFixture>) {
  const scenes = ['清晨', '入夜'].map((heading) => ({ heading, body: '沿河行走', seconds: 2 }))
  const shots = [0, 60].map((start) => ({ start, end: start + 60, camera: '推近' }))
  return files.release([
    {
      ...bundleItem('walk'),
      kind: 'ic-remake',
      title: '沿河漫步',
      payload: {
        referenceStatus: '目录原片仅供对照，摘要与工程记录不一致。',
        documents: {
          'canvas.json': { scenes, ratio: '16:9' },
          'remake-map.json': { fps: 30, frames: 120, shots },
          'remake-review.json': { checked: true, score: 0.8 },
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

async function verifyDraft(page: Page, dialog: Locator) {
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/bundles')) reads.push(r.url())
  })
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(dialog.getByRole('button', { name: /02.*灯火/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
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
        await second.click()
        await dialog.getByRole('button', { name: '上一镜' }).click()
        await expect(dialog.getByLabel('镜头标题')).toHaveValue('清晨')
        await dialog.getByRole('button', { name: '下一镜' }).click()
        await dialog.getByRole('button', { name: '导入为可编辑副本' }).click()
        await expect(dialog.getByText(/已导入.*1/)).toBeVisible()
        await expect(second).toHaveAttribute('aria-pressed', 'true')
        await dialog.getByLabel('镜头标题').fill('灯火')
        await verifyDraft(page, dialog)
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
