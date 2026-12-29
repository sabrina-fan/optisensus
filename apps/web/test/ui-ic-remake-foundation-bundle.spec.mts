import { mkdir } from 'node:fs/promises'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { generateSyntheticMultiShotMp4 } from '../../api/test/support/remake-plan-media-fixtures.mts'
import { resolveTools } from '../../api/src/render/engine-support.ts'
import { login as loginHarness, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import { root } from './support/identity-fixtures.mts'
import { assertNoSecretText } from './support/identity-web-support.mts'

const phase = process.env.REMAKE_EVIDENCE_PHASE === 'before' ? 'before' : 'after'
const evidenceDir = resolve(root, '.cache/ic-remake-foundation-1229', phase)
let multiShotBytes: Buffer

test.beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-ic-remake-foundation-'))
  try {
    const tools = resolveTools(undefined)
    generateSyntheticMultiShotMp4(tools.ffmpegPath, join(dir, 'multi.mp4'))
    multiShotBytes = readFileSync(join(dir, 'multi.mp4'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(resolve(evidenceDir, test.info().project.name), { recursive: true })
  await page.screenshot({ path: resolve(evidenceDir, test.info().project.name, name), fullPage: true })
}

function buildBundleRelease() {
  const files = bundleFixture()
  const video = files.asset(multiShotBytes, 'clip', 'shared', 'video/mp4')
  const release = files.release([
    {
      ...bundleItem('foundation-walk', [video]),
      kind: 'ic-remake',
      title: '沿河漫步',
      payload: {
        referenceStatus: '合成参考仅供对照。',
        documents: {
          'canvas.json': {
            ratio: '16:9',
            scenes: [
              { heading: '清晨', body: '沿河行走', narration: '清晨出发', seconds: 1 },
              { heading: '入夜', body: '沿河行走', narration: '灯火渐起', seconds: 1 },
              { heading: '归途', body: '沿河行走', narration: '平安归途', seconds: 1 },
            ],
          },
          'remake-map.json': {
            fps: 30,
            frames: 90,
            shots: [
              { start: 0, end: 30, camera: 'push' },
              { start: 30, end: 60, camera: 'follow' },
              { start: 60, end: 90, camera: 'fixed' },
            ],
            sound: { hasAudio: true, waveform: [0, 0.15, 0.45, 0.22, 0.05] },
          },
          'remake-review.json': { checked: true, score: 0.85, fileHash: video.sha256 },
        },
      },
    },
  ])
  return { files, release }
}

async function publishBundle(harness: Harness, release: unknown): Promise<void> {
  const admin = harness.context()
  const post = (action: string, body: object) =>
    flowAdminRequest(admin, `/v1/admin/bundles/${action}`, {
      method: 'POST',
      body,
    })
  const preflight = await post('preflight', { release })
  expect(preflight.status, preflight.text).toBe(200)
  const digest = (preflight.body as { digest: string }).digest
  const publish = await post('publish', {
    release,
    digest,
    targetUserId: null,
  })
  expect(publish.status, publish.text).toBe(201)
}

async function openSyntheticBundleEditor(page: Page, origin: string) {
  await page.goto(`${origin}/ic-015/remake`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('remake-workbench')).toBeVisible()
  const openTrigger = page.getByRole('button', { name: '导入工程', exact: true })
  await openTrigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: '逐镜复刻工程' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(openTrigger).toBeFocused()
  await openTrigger.click()
  await expect(dialog).toBeVisible()
  return { openTrigger, dialog }
}

async function expectTimelineKeyboardAndPlayback(
  page: Page,
  dialog: Locator,
  videoElement: Locator,
): Promise<void> {
  await expect(dialog.getByRole('slider', { name: '逐镜时间轴' })).toBeVisible()
  await expect(dialog.locator('nav canvas:visible')).toHaveCount(3)
  let reads = 0
  const countRequests = (request: { url(): string }) => {
    if (new URL(request.url()).pathname.includes('/bundles')) reads += 1
  }
  page.on('request', countRequests)
  await dialog.getByRole('button', { name: /02.*入夜/ }).click()
  await expect
    .poll(() => videoElement.evaluate((video) => (video as HTMLVideoElement).currentTime))
    .toBeCloseTo(1)
  await videoElement.focus()
  await page.keyboard.press('Space')
  await expect.poll(() => videoElement.evaluate((video) => !(video as HTMLVideoElement).paused)).toBe(true)
  await expect
    .poll(() => videoElement.evaluate((video) => (video as HTMLVideoElement).currentTime))
    .toBeGreaterThan(1.05)
  await page.keyboard.press('Space')
  await expect.poll(() => videoElement.evaluate((video) => (video as HTMLVideoElement).paused)).toBe(true)
  const slider = dialog.getByRole('slider', { name: '逐镜时间轴' })
  await slider.press('Home')
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('清晨')
  await slider.press('End')
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('归途')
  await page.waitForTimeout(200)
  expect(reads, '镜头选择和时间轴键盘操作不得额外读取工程').toBe(0)
  page.off('request', countRequests)
}

async function createAndReopenCopy(page: Page, dialog: Locator, openTrigger: Locator): Promise<string[]> {
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.includes('/bundles')) {
      writes.push(new URL(request.url()).pathname.split('/').at(-1)!)
    }
  })
  await dialog.getByRole('button', { name: '导入为可编辑副本' }).click()
  await expect(dialog.getByText(/已导入.*1/u)).toBeVisible()
  await dialog.getByRole('button', { name: /02.*入夜/ }).click()
  await dialog.getByLabel('镜头标题').fill('灯火')
  await dialog.getByRole('button', { name: '保存副本' }).click()
  await expect(dialog.getByText(/已保存.*2/u)).toBeVisible()
  await screenshot(page, '04-import-editor-before-close.png')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(openTrigger).toBeFocused()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '最近工程', exact: true }).click()
  await expect(dialog.getByRole('heading', { level: 3 }).first()).toContainText('我的副本')
  await dialog.getByRole('button', { name: /沿河漫步.*副本/u }).click()
  await dialog.getByRole('button', { name: /02.*灯火/u }).click()
  await expect(dialog.getByLabel('镜头标题')).toHaveValue('灯火')
  await dialog.getByRole('button', { name: '沿河漫步', exact: true }).click()
  await expect(dialog.getByRole('button', { name: /02.*入夜/u })).toBeVisible()
  return writes
}

async function runBundleScenario(
  page: Page,
  harness: Harness,
  origin: string,
  release: unknown,
): Promise<void> {
  await publishBundle(harness, release)
  const { group } = await harness.scenario('remake')
  await loginHarness(page, origin, group.account.cookie)
  const { openTrigger, dialog } = await openSyntheticBundleEditor(page, origin)
  await dialog.getByRole('button', { name: '沿河漫步' }).click()
  const videoElement = dialog.locator('video')
  await expectTimelineKeyboardAndPlayback(page, dialog, videoElement)
  const writes = await createAndReopenCopy(page, dialog, openTrigger)
  expect(harness.modelSimulator.operations).toHaveLength(0)
  expect(writes).toEqual(['copy', 'save'])
  await assertNoSecretText(await page.content())
}

test('逐镜工程正式入口完成播放选择、副本保存重开、Esc 回焦且不调用模型', async ({ page }) => {
  const { files, release } = buildBundleRelease()
  try {
    await withAssistant(page, (harness, origin) => runBundleScenario(page, harness, origin, release), {
      OPTISENSUS_BUNDLE_ROOT: files.root,
    })
  } finally {
    files.close()
  }
})
