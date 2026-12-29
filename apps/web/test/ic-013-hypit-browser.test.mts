import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { attr, text, waitAttr } from './support/ic-013-hypit-lab-harness.mts'
import { installHypitLab } from './support/ic-013-hypit-lab-runner.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const fixtureDir = join(root, 'apps/web/public/ic-013/fixtures')
const cutsPath = join(fixtureDir, 'cuts.mp4')
const activeHarness = installHypitLab()

type ExportManifestShape = {
  format: string
  app: string
  tool: { compatibility: string; internalUseOnly: boolean; licenseNotice: string }
  scenario: string
  project: { path: string; bytes: number; sha256: string }[]
  output: { path: string; publishedInBrowser: boolean }
}

function fileSha(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

async function verifySourceImport(page: Page, screenshotPath: string): Promise<void> {
  const cutsSha = fileSha(cutsPath)
  await page.getByTestId('hypit-upload-input').setInputFiles(cutsPath)
  await waitAttr(page, 'hypit-upload-result', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-upload-result', 'kind'), 'upload')
  assert.equal(await attr(page, 'hypit-upload-result', 'file-name'), 'cuts.mp4')
  assert.equal(await attr(page, 'hypit-upload-result', 'origin'), 'upload:local')
  assert.equal(await attr(page, 'hypit-upload-result', 'bytes'), '29886')
  assert.equal(await attr(page, 'hypit-upload-result', 'sha256'), cutsSha)
  await page.getByTestId('hypit-link-input').fill('https://untrusted.example/video.mp4')
  await page.getByTestId('hypit-link-import').click()
  await waitAttr(page, 'hypit-link-result', 'state', 'failed')
  assert.equal(await attr(page, 'hypit-link-result', 'code'), 'SOURCE_UNAUTHORIZED')
  assert.match(await text(page, 'hypit-link-result'), /未授权/u)
  await page.getByTestId('hypit-link-input').fill('http://user:secret@127.0.0.1:4000/video.mp4')
  await page.getByTestId('hypit-link-import').click()
  await waitAttr(page, 'hypit-link-result', 'code', 'SOURCE_CREDENTIALS')
  assert.match(await text(page, 'hypit-link-result'), /凭据/u)
  await page.getByTestId('hypit-source-panel').screenshot({ path: screenshotPath })
  await page.getByTestId('hypit-link-fixture').click()
  await waitAttr(page, 'hypit-link-result', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-link-result', 'file-name'), 'cuts.mp4')
  assert.equal(await attr(page, 'hypit-link-result', 'bytes'), '29886')
  assert.equal(await attr(page, 'hypit-link-result', 'sha256'), cutsSha)
  assert.match(await attr(page, 'hypit-link-result', 'origin'), /^http:\/\/127\.0\.0\.1:\d+$/u)
}

async function verifyProbes(page: Page): Promise<void> {
  await page.getByTestId('hypit-probe-cuts-button').click()
  await waitAttr(page, 'hypit-probe-cuts', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'duration'), '3')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'width'), '480')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'height'), '270')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'frame-rate'), '30')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'audio'), 'true')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'codecs'), 'avc1,mp4a')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'bytes'), '29886')
  assert.equal(await attr(page, 'hypit-probe-cuts', 'sha256'), fileSha(cutsPath))
  await page.getByTestId('hypit-probe-cfr25-button').click()
  await waitAttr(page, 'hypit-probe-cfr25', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'duration'), '1.2')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'width'), '480')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'height'), '270')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'frame-rate'), '25')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'audio'), 'false')
  assert.equal(await attr(page, 'hypit-probe-cfr25', 'codecs'), 'avc1')
}

async function verifyFrameDiff(page: Page): Promise<void> {
  await page.getByTestId('hypit-select-frame').click()
  await waitAttr(page, 'hypit-frame-comparison', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'requested'), '0.75')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'frame-rate'), '25')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'hypit-index'), '19')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'hypit-at'), '0.76')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'canvas-index'), '18')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'canvas-at'), '0.72')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'published'), 'false')
  await page.waitForFunction(() => {
    const images = Array.from(document.querySelectorAll('[data-testid="hypit-selected-frames"] img'))
    if (images.length !== 2) return false
    return images.every((node) => {
      const image = node as HTMLImageElement
      return image.complete && image.naturalWidth > 0
    })
  })
  const frameImages = await page
    .getByTestId('hypit-selected-frames')
    .locator('img')
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const image = node as HTMLImageElement
        return { width: image.naturalWidth, height: image.naturalHeight, alt: image.alt }
      }),
    )
  assert.deepEqual(frameImages, [
    { width: 480, height: 270, alt: '合成 cfr25 帧 18' },
    { width: 480, height: 270, alt: '合成 cfr25 帧 19' },
  ])
  await page.getByTestId('hypit-frame-time').fill('2.5')
  await page.getByTestId('hypit-select-frame').click()
  await waitAttr(page, 'hypit-frame-comparison', 'state', 'failed')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'code'), 'MEDIA_OUT_OF_RANGE')
  assert.equal(await attr(page, 'hypit-frame-comparison', 'published'), 'false')
  assert.equal(await page.getByTestId('hypit-selected-frames').count(), 0)
  await page.getByTestId('hypit-frame-time').fill('0.750')
  await page.getByTestId('hypit-select-frame').click()
  await waitAttr(page, 'hypit-frame-comparison', 'state', 'ok')
}

async function verifyCutAndTile(page: Page): Promise<void> {
  await page.getByTestId('hypit-cut-start').fill('2.5')
  await page.getByTestId('hypit-cut-end').fill('3.5')
  await page.getByTestId('hypit-check-cut').click()
  await waitAttr(page, 'hypit-cut-result', 'state', 'failed')
  assert.equal(await attr(page, 'hypit-cut-result', 'code'), 'MEDIA_OUT_OF_RANGE')
  assert.equal(await attr(page, 'hypit-cut-result', 'artifact'), 'rejected')
  assert.match(await text(page, 'hypit-cut-result'), /未发布残片/u)
  await page.getByTestId('hypit-cut-start').fill('1')
  await page.getByTestId('hypit-cut-end').fill('2')
  await page.getByTestId('hypit-check-cut').click()
  await waitAttr(page, 'hypit-cut-result', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-cut-result', 'seconds'), '1')
  assert.equal(await attr(page, 'hypit-cut-result', 'artifact'), 'validated')
  await page.getByTestId('hypit-check-tile').click()
  await waitAttr(page, 'hypit-tile-result', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-tile-result', 'columns'), '3')
  assert.equal(await attr(page, 'hypit-tile-result', 'rows'), '1')
  assert.equal(await attr(page, 'hypit-tile-result', 'frames'), '12,42,72')
}

test('来源导入与拒绝、媒体探测、0.750 秒命中帧 19 差异与边界检查', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await waitAttr(page, 'hypit-lab', 'hydrated', 'true')
    await verifySourceImport(page, active.screenshotPath('source-policy.png'))
    await verifyProbes(page)
    await verifyFrameDiff(page)
    await verifyCutAndTile(page)
    await page
      .getByTestId('hypit-media-panel')
      .screenshot({ path: active.screenshotPath('media-frame-diff.png') })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

async function verifyCompileFailure(page: Page, screenshotPath: string): Promise<void> {
  await page.getByTestId('hypit-compile-check').click()
  await waitAttr(page, 'hypit-compile-status', 'state', 'blocked')
  assert.equal(await attr(page, 'hypit-compile-status', 'code'), 'SVML_BUILD_FAILED')
  assert.equal(await attr(page, 'hypit-compile-status', 'published'), 'false')
  assert.equal(await attr(page, 'hypit-counts', 'units'), '2')
  assert.equal(await attr(page, 'hypit-counts', 'assets'), '2')
  assert.equal(await attr(page, 'hypit-counts', 'modules'), '13')
  assert.equal(await attr(page, 'hypit-counts', 'output-count'), '28')
  assert.equal(await attr(page, 'hypit-plan', 'request-count'), '6')
  assert.equal(await attr(page, 'hypit-plan', 'local-count'), '6')
  assert.equal(await attr(page, 'hypit-plan', 'provider-count'), '0')
  assert.equal(await attr(page, 'hypit-build-gate', 'state'), 'failed')
  assert.equal(await attr(page, 'hypit-build-gate', 'code'), 'SVML_BUILD_FAILED')
  assert.equal(await attr(page, 'hypit-build-gate', 'published'), 'false')
  assert.match(await attr(page, 'hypit-build-gate', 'producer-failure'), /already contains speech\./u)
  assert.match(await text(page, 'hypit-build-gate'), /Visual Track showcase already contains speech\./u)
  assert.equal(await attr(page, 'hypit-preview', 'published'), 'false')
  assert.equal(await page.getByTestId('hypit-preview-card').count(), 0)
  assert.equal(await page.getByTestId('hypit-preview-caption').count(), 0)
  assert.equal(await page.getByTestId('hypit-export').isDisabled(), true)
  await page.getByTestId('hypit-compile-panel').screenshot({ path: screenshotPath })
  await page
    .getByTestId('hypit-preview-panel')
    .screenshot({ path: screenshotPath.replace('compile-preview-failure', 'preview-blocked') })
}

async function verifyOneClipReady(page: Page, screenshotPath: string): Promise<void> {
  await page.getByTestId('hypit-scenario').selectOption('one-clip')
  await waitAttr(page, 'hypit-compile-status', 'state', 'idle')
  await page.getByTestId('hypit-compile-check').click()
  await waitAttr(page, 'hypit-compile-status', 'state', 'ready')
  assert.equal(await attr(page, 'hypit-compile-status', 'code'), 'OK')
  assert.equal(await attr(page, 'hypit-compile-status', 'published'), 'true')
  assert.equal(await attr(page, 'hypit-counts', 'units'), '2')
  assert.equal(await attr(page, 'hypit-counts', 'assets'), '1')
  assert.equal(await attr(page, 'hypit-counts', 'modules'), '11')
  assert.equal(await attr(page, 'hypit-counts', 'output-count'), '21')
  assert.equal(await attr(page, 'hypit-check', 'run'), 'one-clip.svrun')
  assert.equal(await attr(page, 'hypit-check', 'author'), 'one-clip.svml')
  assert.equal(await attr(page, 'hypit-check', 'frontend'), '@hypit/markup/run@1')
  assert.equal(await attr(page, 'hypit-plan', 'request-count'), '6')
  assert.equal(
    await attr(page, 'hypit-plan', 'endpoints'),
    'media.local,media.local,media.local,media.local,media.local,html.local',
  )
  assert.equal(await attr(page, 'hypit-build-gate', 'state'), 'ok')
  assert.equal(await attr(page, 'hypit-build-gate', 'published'), 'true')
  assert.equal(await attr(page, 'hypit-preview', 'published'), 'true')
  assert.equal(await attr(page, 'hypit-preview', 'scenario'), 'one-clip')
  assert.equal(await page.getByTestId('hypit-preview-card').count(), 1)
  const caption = page.getByTestId('hypit-preview-caption')
  assert.equal(await caption.textContent(), 'Hypit 合成渲染 · 内部验证')
  const fontFamily = await caption.evaluate((node) => getComputedStyle(node).fontFamily)
  assert.match(fontFamily, /Noto Sans CJK SC|PingFang SC/u)
  const captionBox = await caption.boundingBox()
  assert.ok(captionBox !== null && captionBox.width > 80 && captionBox.height > 10)
  await page.getByTestId('hypit-preview-panel').screenshot({ path: screenshotPath })
}

async function verifyExport(page: Page, screenshotPath: string): Promise<void> {
  const downloadPromise = page.waitForEvent('download', { timeout: 20000 })
  await page.getByTestId('hypit-export').click()
  const download = await downloadPromise
  await waitAttr(page, 'hypit-export-result', 'state', 'ok')
  assert.equal(await attr(page, 'hypit-export-result', 'format'), 'hypit.export.preview@1')
  assert.equal(await attr(page, 'hypit-export-result', 'scenario'), 'one-clip')
  assert.equal(await attr(page, 'hypit-export-result', 'files'), '5')
  assert.equal(await attr(page, 'hypit-export-result', 'internal-only'), 'true')
  assert.equal(await attr(page, 'hypit-export-result', 'output-published'), 'false')
  assert.equal(download.suggestedFilename(), 'hypit-export-preview-one-clip.json')
  const downloadPath = await download.path()
  assert.ok(downloadPath !== null)
  const manifest = JSON.parse(readFileSync(downloadPath, 'utf8')) as ExportManifestShape
  assert.equal(manifest.format, 'hypit.export.preview@1')
  assert.equal(manifest.app, 'infinite-canvas')
  assert.equal(manifest.tool.compatibility, '@hypit/hypit 0.3.8 CLI surface')
  assert.equal(manifest.tool.internalUseOnly, true)
  assert.match(manifest.tool.licenseNotice, /Hypit\.AI/u)
  assert.equal(manifest.scenario, 'one-clip')
  assert.equal(manifest.output.path, 'output/final.mp4')
  assert.equal(manifest.output.publishedInBrowser, false)
  assert.deepEqual(
    manifest.project.map((entry) => entry.path),
    [
      'project/hypit.runtime.json',
      'project/one-clip.svml',
      'project/one-clip.svrun',
      'project/recipes.svs',
      'project/rounded.png',
    ],
  )
  assert.ok(manifest.project.every((entry) => /^[0-9a-f]{64}$/u.test(entry.sha256)))
  assert.equal(await page.getByTestId('hypit-export-file').count(), 5)
  await page.getByTestId('hypit-export-panel').screenshot({ path: screenshotPath })
}

async function verifyTwoTracks(page: Page, screenshotPath: string): Promise<void> {
  await page.getByTestId('hypit-scenario').selectOption('two-tracks')
  await waitAttr(page, 'hypit-compile-status', 'state', 'idle')
  await page.getByTestId('hypit-compile-check').click()
  await waitAttr(page, 'hypit-compile-status', 'state', 'ready')
  assert.equal(await attr(page, 'hypit-counts', 'units'), '3')
  assert.equal(await attr(page, 'hypit-counts', 'assets'), '2')
  assert.equal(await attr(page, 'hypit-counts', 'modules'), '14')
  assert.equal(await attr(page, 'hypit-counts', 'output-count'), '30')
  assert.equal(await attr(page, 'hypit-preview', 'scenario'), 'two-tracks')
  const cards = page.getByTestId('hypit-preview-card')
  assert.equal(await cards.count(), 2)
  assert.deepEqual(
    await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-clip-id'))),
    ['rounded-card', 'flush-card'],
  )
  assert.deepEqual(await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-slot'))), [
    'speech',
    'speech',
  ])
  await page.getByTestId('hypit-preview-panel').screenshot({ path: screenshotPath })
}

async function verifyFrameOnResize(page: Page) {
  const original = page.viewportSize()!
  const results = page.getByRole('region', { name: '预览与清单导出', exact: true })
  assert.equal(await results.getByTestId('hypit-preview').isVisible(), true)
  assert.equal(await results.getByTestId('hypit-export').isEnabled(), true)
  const tools = page.getByRole('region', { name: '编译预检', exact: true })
  assert.equal(await tools.getByTestId('hypit-compile-check').isVisible(), true)
  const frame = page.getByTestId('hypit-preview-frame')
  const next = String(Number(await frame.inputValue()) + 1)
  await frame.press('ArrowRight')
  await waitAttr(page, 'hypit-preview', 'frame', next)
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, colorScheme, {
        timeout: 3000,
      })
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: activeHarness().screenshotPath(`preflight-${width}-${colorScheme}.png`),
        animations: 'disabled',
        fullPage: true,
      })
      assert.equal(await frame.evaluate((el) => el === document.activeElement), true)
      assert.equal(await frame.inputValue(), next)
      assert.equal(await attr(page, 'hypit-preview', 'scenario'), 'two-tracks')
      assert.equal(await attr(page, 'hypit-preview', 'frame'), next)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    }
  }
  await page.setViewportSize(original)
}

async function verifyLicense(page: Page, screenshotPath: string): Promise<void> {
  const license = await text(page, 'hypit-license')
  assert.match(license, /Hypit\.AI/u)
  assert.match(license, /未放行/u)
  assert.match(license, /ENG-RIGHTS/u)
  assert.match(license, /@hypit\/hypit 0\.3\.8 CLI surface/u)
  const diagnostics = await text(page, 'hypit-diagnostics')
  assert.match(diagnostics, /DEPENDENCY_MISSING/u)
  assert.match(diagnostics, /RENDER_TIMEOUT/u)
  assert.match(diagnostics, /SVML_BUILD_FAILED/u)
  await page.getByTestId('hypit-license').screenshot({ path: screenshotPath })
}

test('编译失败不发布、对照预览中文字体与导出清单下载', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await waitAttr(page, 'hypit-lab', 'hydrated', 'true')
    const primary = await page.getByTestId('hypit-compile-check').boundingBox()
    assert.ok(
      primary && primary.y >= 0 && primary.y < page.viewportSize()!.height * 0.4,
      '首屏直接显示工作区',
    )
    await verifyCompileFailure(page, active.screenshotPath('compile-preview-failure.png'))
    await verifyOneClipReady(page, active.screenshotPath('preview-one-clip.png'))
    await verifyExport(page, active.screenshotPath('export-manifest-preview.png'))
    await verifyTwoTracks(page, active.screenshotPath('preview-two-tracks.png'))
    await verifyFrameOnResize(page)
    await verifyLicense(page, active.screenshotPath('license-and-boundaries.png'))
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})
