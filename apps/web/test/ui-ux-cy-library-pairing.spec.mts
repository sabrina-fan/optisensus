import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { makeMp4 } from '../../api/test/support/library-media-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'
import { waitForCompare, waitForUpload, waitForPrepare } from './support/cy-002-library-web-flow.mts'
import {
  startScriptPairingWebServices,
  syntheticVideo,
  type ScriptPairingWebServices,
} from './support/cy-004-script-pairing-web-services.mts'

const longName = '晨光中的芦苇与湖畔长镜头'.repeat(4)
const manuscript = '第一缕阳光穿过芦苇，远处飞鸟掠过湖面。'.repeat(10)

function expiredCapabilities(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('合成能力响应无效')
  const root = value as Record<string, unknown>
  if (!Array.isArray(root.profiles)) throw new Error('合成能力列表无效')
  const profiles = root.profiles.map((profile: unknown) => {
    if (typeof profile !== 'object' || profile === null || Array.isArray(profile))
      throw new Error('合成能力项无效')
    return {
      ...(profile as Record<string, unknown>),
      available: false,
      unavailableReason: 'MODEL_AUTHORIZATION_EXPIRED',
    }
  })
  return { ...root, profiles }
}

async function inspect(page: Page, tool: string, anchor: string, breaks: number[], ready = async () => {}) {
  const calls: string[] = []
  const watch = (r: import('@playwright/test').Request) => {
    if (r.url().includes('/api/')) calls.push(r.method() + ' ' + new URL(r.url()).pathname)
  }
  page.on('request', watch)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440, ...breaks.flatMap((n) => [n - 1, n, n + 1])]) {
      await page.setViewportSize({ width, height: 900 })
      const target = page.getByTestId(anchor).first()
      await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await expect(target).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if ([390, 820, 1440].includes(width)) {
        await ready()
        await page.screenshot({
          path: '../../.cache/cy-library-pairing/' + tool + '-' + width + '-' + colorScheme + '.png',
          animations: 'disabled',
        })
      }
    }
  }
  page.off('request', watch)
  expect(calls.filter((call) => !call.includes('/sources/'))).toEqual([])
}

async function recovery(page: Page, url: string, library: boolean) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    library ? '**/library/items' : '**/script-pairings',
    async (route) => {
      await pending
      await route.fulfill({ status: 503, json: { message: '合成读取失败' } })
    },
    { times: 1 },
  )
  const nav = page.goto(url, { waitUntil: 'domcontentloaded' })
  try {
    await expect(
      library ? page.getByText('正在加载项目素材集…') : page.getByTestId('pairing-loading'),
    ).toBeVisible()
  } finally {
    release()
  }
  await nav
  const error = page.getByTestId(library ? 'library-load-error' : 'pairing-load-error')
  await expect(error).toBeVisible()
  if (library) {
    await page.getByRole('button', { name: '刷新素材' }).press('Enter')
    await expect(page.getByTestId('library-items-empty')).toBeVisible()
  } else {
    await page.reload()
    await expect(page).toHaveURL(url)
    await expect(page.getByTestId('script-pairing-workspace')).toBeVisible()
  }
  await expect(error).toHaveCount(0)
}

function colorClip(): Buffer {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'smptebars=size=640x360:rate=25',
      '-t',
      '1',
      '-c:v',
      'libvpx-vp9',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
}

async function libraryView(page: Page) {
  const buffer = colorClip()
  const name = longName + '.webm'
  await page.getByTestId('upload-book-id').fill('fedcba9876543210')
  await waitForCompare(page, () =>
    page.getByTestId('library-file-input').setInputFiles([
      { name, mimeType: 'video/webm', buffer },
      { name: '启动镜头.mp4', mimeType: 'video/mp4', buffer: makeMp4({ tag: 'PairInspect' }) },
    ]),
  )
  for (const select of await page.getByTestId('compare-category').all()) await select.selectOption('flip')
  const sources: string[] = []
  const trackSource = (request: import('@playwright/test').Request) => {
    if (request.url().endsWith('/video')) sources.push(new URL(request.url()).pathname)
  }
  page.on('request', trackSource)
  await waitForUpload(page)
  const frame = page.getByRole('img', { name: name + ' 首帧' })
  await expect(frame).toBeVisible()
  await expect.poll(() => sources.length).toBe(2)
  page.off('request', trackSource)
  expect(new Set(sources).size).toBe(2)
  expect(
    await frame.evaluate(
      (el) => (el as HTMLCanvasElement).getContext('2d')!.getImageData(12, 12, 1, 1).data[0],
    ),
  ).toBeGreaterThan(140)
  await inspect(page, 'library', 'library-item', [760, 940, 1159], async () => {
    await expect(frame).toBeVisible()
  })
  await expect(page.getByTestId('library-item')).toHaveCount(2)
  await page
    .getByTestId('library-item')
    .filter({ hasText: '启动镜头.mp4' })
    .getByRole('button', { name: '填入选镜条件' })
    .press('Enter')
  await expect(page.getByTestId('selection-book-id')).toBeFocused()
  await page.route(
    '**/selection/prepare',
    (route) =>
      route.fulfill({ status: 201, json: { job: { id: 'expired-test', status: 'expired', shots: [] } } }),
    { times: 1 },
  )
  await waitForPrepare(page)
  await expect(page.getByTestId('job-status')).toHaveText('已过期')
  await expect(page.getByTestId('job-commit')).toHaveCount(0)
}

async function pairingView(page: Page, services: ScriptPairingWebServices) {
  const by = (id: string) => page.getByTestId('pairing-' + id)
  await by('video-input').setInputFiles({
    name: longName + '.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticVideo(3),
  })
  await expect(by('video-item')).toHaveCount(1)
  await by('script-input').setInputFiles({
    name: '湖面.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(manuscript),
  })
  await expect(by('script-item')).toBeVisible()
  await by('manuscript-input').fill(manuscript)
  await by('save-manuscript').click()
  await expect(by('manuscript-preview')).toContainText('第一缕阳光')
  services.speechSimulator.failNext(503, 'MODEL_UNAVAILABLE')
  await by('transcribe').click()
  await expect(by('draft-error')).toContainText('转写失败')
  await expect(by('manuscript-input')).toHaveValue(manuscript)
  await by('transcribe').click()
  await expect(by('draft')).toHaveAttribute('data-status', 'generating')
  await by('refresh-draft').click()
  await expect(by('draft-word')).toHaveCount(6)
  const speechRequests = services.speechSimulator.requests
  expect(
    speechRequests.filter(
      (request) => request.method === 'POST' && request.path === '/v1/speech/transcriptions',
    ),
  ).toHaveLength(1)
  expect(
    speechRequests.some(
      (request) => request.method === 'GET' && request.path.startsWith('/v1/speech/transcriptions/'),
    ),
  ).toBe(true)
  await page.reload()
  await expect(by('manuscript-input')).toHaveValue(manuscript)
  await expect(by('draft-word').nth(3)).toHaveAttribute('data-begin-ms', '6000')
  await expect(by('draft-word').nth(3)).toHaveAttribute('data-end-ms', '6700')
  await expect(by('timing-gaps')).toContainText('missing_word_timing')
  await expect(by('model-select')).toBeVisible()
  await inspect(page, 'pairing', 'pairing-draft-original', [560, 680, 700])
  await page.setViewportSize({ width: 1440, height: 900 })
  let capabilityReads = 0
  await page.route('**/capabilities?purpose=speech.transcribe', async (route) => {
    capabilityReads += 1
    const response = await route.fetch()
    await route.fulfill({ response, json: expiredCapabilities(await response.json()) })
  })
  await page.reload()
  await expect(by('model-unavailable')).toContainText('过期')
  await expect(by('transcribe')).toBeDisabled()
  expect(capabilityReads).toBe(1)
}

for (const tool of ['library', 'script-pairing']) {
  test('CY 读取恢复、断点与撤权 ' + tool, async ({ page }) => {
    const services = await startScriptPairingWebServices()
    const blocked: string[] = []
    try {
      await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
      await login(page, services.webBase, services.cookie)
      await page.setViewportSize({ width: 1440, height: 900 })
      const url =
        services.webBase +
        '/workbench/cy/projects/' +
        services.projectId +
        '/' +
        tool +
        '?workspaceId=' +
        services.workspaceId
      await recovery(page, url, tool === 'library')
      if (tool === 'library') await libraryView(page)
      else await pairingView(page, services)
      await revokeEntitlement(services.apiBase, services.cookie, services.workspaceId, 'cy')
      await page.reload()
      await expect(page.getByTestId(tool + '-denied')).toBeVisible()
      await expect(page.getByTestId(tool + '-workspace')).toHaveCount(0)
      expect(blocked).toEqual([])
    } finally {
      await services.close()
    }
  })
}
