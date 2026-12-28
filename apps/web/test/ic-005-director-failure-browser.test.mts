import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { expect, type Page } from '@playwright/test'
import { attr, text, waitAttr, waitText } from './support/ic-005-director-lab-harness.mts'
import { installDirectorLab } from './support/ic-005-director-lab-runner.mts'

const activeHarness = installDirectorLab()
const PROP_SHA = 'd3767969684d3334e3631c15ac74c72e62342439c5fa063c0c8136def5bb91d2'

async function openReadyStage(page: Page): Promise<void> {
  await waitAttr(page, 'director-lab', 'hydrated', 'true')
  await page.getByTestId('director-open').click()
  await waitAttr(page, 'director-stage', 'ready', 'true')
  await page.getByTestId('director-stage-canvas').waitFor()
}

async function waitCanvasKey(page: Page, key: string): Promise<void> {
  await page.waitForFunction(
    (expected) => {
      const canvas = document.querySelector('[data-testid="director-stage-canvas"]')
      return (
        canvas?.getAttribute('data-ready') === 'true' && canvas?.getAttribute('data-render-key') === expected
      )
    },
    key,
    { timeout: 20000 },
  )
}

async function verifyShot(page: Page, testId: string, width: number, height: number): Promise<string> {
  const actual = await page.getByTestId(testId).evaluate(async (node) => {
    const image = node as HTMLImageElement
    const response = await fetch(image.src)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const sha256 = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
    return {
      prefix: image.src.slice(0, 22),
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      sha256,
      header: Array.from(bytes.slice(0, 8)).join(','),
    }
  })
  assert.equal(actual.prefix, 'data:image/png;base64,')
  assert.equal(actual.header, '137,80,78,71,13,10,26,10')
  assert.equal(actual.naturalWidth, width)
  assert.equal(actual.naturalHeight, height)
  assert.match(actual.sha256, /^[0-9a-f]{64}$/)
  return actual.sha256
}

async function verifyBrokenBlocked(page: Page, screenshotPath: string): Promise<void> {
  await page.getByTestId('director-load-broken').click()
  await waitAttr(page, 'director-load-status', 'state', 'error')
  await page.getByTestId('director-load-failure').waitFor()
  assert.match(await text(page, 'director-load-status'), /模型加载失败/)
  assert.match(await text(page, 'director-load-failure'), /已阻止取景写回/)
  assert.equal(await attr(page, 'director-capture-guard', 'state'), 'blocked')
  assert.match(await text(page, 'director-capture-guard'), /模型加载失败/)
  assert.equal(await page.getByTestId('director-capture').isDisabled(), true)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '1')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '0')
  assert.equal(await attr(page, 'graph-summary', 'shots'), '0')
  assert.equal(await attr(page, 'graph-summary', 'media'), '0')
  assert.equal(await attr(page, 'graph-node-director-1', 'revision'), '1')
  assert.equal(await page.locator('[data-testid^="graph-image-"]').count(), 0)
  await page.getByTestId('director-stage').screenshot({ path: screenshotPath })
}

async function clearErrorAndImportLocal(page: Page, propText: string): Promise<void> {
  await page.getByTestId('director-clear-load-error').click()
  await page.getByTestId('director-load-failure').waitFor({ state: 'detached' })
  await waitAttr(page, 'director-capture-guard', 'state', 'clear')
  assert.equal(await page.getByTestId('director-capture').isDisabled(), false)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '1')
  assert.equal(await attr(page, 'graph-node-director-1', 'revision'), '1')
  await page.getByTestId('director-local-file').setInputFiles({
    name: 'local-crate.obj',
    mimeType: 'model/obj',
    buffer: Buffer.from(propText),
  })
  await waitAttr(page, 'director-asset-asset_local_1', 'status', 'ready')
  await waitAttr(page, 'graph-node-director-1', 'revision', '2')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'source'), 'local')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'version'), '1')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'sha256'), PROP_SHA)
  assert.match(await text(page, 'director-load-status'), /已导入本地模型 local-crate\.obj v1/)
  assert.equal(await page.getByTestId('director-object-model_1').count(), 1)
  await waitCanvasKey(page, 'camera:cam_1:2:2')
  await waitAttr(page, 'director-capture-guard', 'state', 'clear')
  assert.equal(await attr(page, 'director-stage', 'objects'), '2')
  assert.equal(await attr(page, 'director-stage', 'assets'), '2')
}

async function captureFirstLocal(page: Page, screenshotPath: string): Promise<string> {
  await page.getByTestId('director-capture').click()
  await waitAttr(page, 'director-capture-status', 'state', 'ok')
  await waitText(page, 'director-capture-status', 'director-shot-1')
  const firstSha = await verifyShot(page, 'graph-image-director-shot-1', 1280, 720)
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'sha256'), firstSha)
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'revision'), '2')
  const lineage = await text(page, 'graph-lineage-director-shot-1')
  assert.match(lineage, /来源:director-1/)
  assert.match(lineage, /导演台 v2/)
  assert.match(lineage, /机位 1（机位 1）/)
  assert.match(lineage, /素材 UE 人偶 v1、local-crate\.obj v1/)
  await page.getByTestId('director-close').click()
  await page.screenshot({ path: screenshotPath, fullPage: true })
  return firstSha
}

async function verifyReopenMissing(page: Page, firstSha: string, screenshotPath: string): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitAttr(page, 'director-lab', 'hydrated', 'true')
  await waitAttr(page, 'director-lab', 'restored', 'true')
  assert.equal(await attr(page, 'director-version', 'revision'), '2')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '2')
  assert.equal(await attr(page, 'graph-summary', 'shots'), '1')
  assert.equal(await verifyShot(page, 'graph-image-director-shot-1', 1280, 720), firstSha)
  await openReadyStage(page)
  await waitAttr(page, 'director-asset-asset_local_1', 'status', 'missing')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'version'), '1')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'sha256'), PROP_SHA)
  assert.match(await text(page, 'director-asset-status-asset_local_1'), /v1 需重新导入/)
  assert.equal(await attr(page, 'director-capture-guard', 'state'), 'blocked')
  assert.match(await text(page, 'director-capture-guard'), /需重新导入/)
  assert.equal(await page.getByTestId('director-capture').isDisabled(), true)
  await waitCanvasKey(page, 'camera:cam_1:2:1')
  await page.getByTestId('director-stage').screenshot({ path: screenshotPath })
}

async function rejectMismatchThenReimport(page: Page, propText: string): Promise<void> {
  const modified = propText.replace('0.280', '0.281')
  await page.getByTestId('director-local-file').setInputFiles({
    name: 'local-crate.obj',
    mimeType: 'model/obj',
    buffer: Buffer.from(modified),
  })
  await waitAttr(page, 'director-load-status', 'state', 'error')
  await page.getByTestId('director-load-failure').waitFor()
  assert.match(await text(page, 'director-load-status'), /摘要与保存版本不一致/)
  assert.equal(await attr(page, 'director-capture-guard', 'state'), 'blocked')
  assert.equal(await attr(page, 'director-asset-asset_local_1', 'status'), 'missing')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '2')
  assert.equal(await attr(page, 'graph-summary', 'shots'), '1')
  await page.getByTestId('director-local-file').setInputFiles({
    name: 'local-crate.obj',
    mimeType: 'model/obj',
    buffer: Buffer.from(propText),
  })
  await waitAttr(page, 'director-asset-asset_local_1', 'status', 'ready')
  await page.getByTestId('director-load-failure').waitFor({ state: 'detached' })
  await waitAttr(page, 'director-capture-guard', 'state', 'clear')
  assert.match(await text(page, 'director-load-status'), /已重新导入 local-crate\.obj v1（摘要一致/)
  assert.equal(await attr(page, 'graph-node-director-1', 'revision'), '2')
  assert.equal(await attr(page, 'director-stage', 'assets'), '2')
  assert.equal(await attr(page, 'director-stage', 'objects'), '2')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '2')
  await waitCanvasKey(page, 'camera:cam_1:2:2')
}

async function captureSecondLocal(
  page: Page,
  firstSha: string,
  screenshotPath: string,
  blocked: string[],
): Promise<void> {
  await page.getByTestId('director-capture').click()
  await waitAttr(page, 'director-capture-status', 'state', 'ok')
  await waitText(page, 'director-capture-status', 'director-shot-2')
  await waitAttr(page, 'graph-summary', 'shots', '2')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '3')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '2')
  assert.equal(await attr(page, 'graph-summary', 'media'), '2')
  assert.equal(await attr(page, 'graph-node-director-shot-2', 'revision'), '2')
  assert.equal(await verifyShot(page, 'graph-image-director-shot-2', 1280, 720), firstSha)
  await page.getByTestId('director-close').click()
  await page.screenshot({ path: screenshotPath, fullPage: true })
  assert.equal(await page.getByTestId('storage-warning').count(), 0)
  assert.equal(await page.getByTestId('action-error').count(), 0)
  assert.deepEqual(blocked, [])
}

test('加载失败不产生失效图片，本地模型重开可辨认版本并需重新导入', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const propText = await readFile(
    new URL('../public/ic-005/fixtures/prop-synth.obj', import.meta.url),
    'utf8',
  )
  const { context, page, blocked } = await active.openPage()
  try {
    await openReadyStage(page)
    await waitCanvasKey(page, 'camera:cam_1:1:1')
    await verifyBrokenBlocked(page, active.screenshotPath('broken-blocked.png'))
    await clearErrorAndImportLocal(page, propText)
    const firstSha = await captureFirstLocal(page, active.screenshotPath('local-captured.png'))
    await verifyReopenMissing(page, firstSha, active.screenshotPath('reopen-local-missing.png'))
    await rejectMismatchThenReimport(page, propText)
    await captureSecondLocal(page, firstSha, active.screenshotPath('reimport-captured.png'), blocked)
  } finally {
    await context.close()
  }
})

test('IC-GLB 损坏响应不产生截图，重试重新鉴权且可恢复', async () => {
  const { page, context, blocked } = await activeHarness().openPage()
  try {
    const actor = '**/api/ic/director/actor?*'
    await page.route(actor, (route) => route.fulfill({ status: 200, body: 'wrong' }))
    await page.reload()
    await page.getByTestId('director-open').click()
    const guard = page.getByTestId('director-capture-guard')
    await expect(guard).toContainText('损坏')
    await expect(page.getByTestId('director-capture')).toBeDisabled()
    await expect(page.getByTestId('graph-summary')).toHaveAttribute('data-shots', '0')
    await page.unroute(actor)
    await page.getByRole('button', { name: '重试加载人偶' }).click()
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('IC-GLB 退出后复制验收页链接不能继续使用上一账号的本机工程', async () => {
  const { page, context } = await activeHarness().openPage()
  try {
    await openReadyStage(page)
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await context.clearCookies()
    await page.reload()
    await expect(page.getByTestId('director-lab')).toHaveCount(0)
    await expect(page.getByTestId('graph-image-director-shot-1')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
