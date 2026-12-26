import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import { startReferenceWebServices } from './support/cy-005-reference-web-services.mts'

import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import {
  animationsUrl,
  animationTemplateSnapshot,
  createExternalTemplate,
} from './support/animation-web-services.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'

async function startReferenceWithBrowser() {
  const previous = process.env.HYPIT_CHROMIUM_PATH
  process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
  try {
    return await startReferenceWebServices()
  } finally {
    if (previous === undefined) delete process.env.HYPIT_CHROMIUM_PATH
    else process.env.HYPIT_CHROMIUM_PATH = previous
  }
}

async function seedInput(services: Awaited<ReturnType<typeof startReferenceWebServices>>) {
  const { apiBase, cookie, workspaceId, projectId } = services
  const { assetId, versionId } = await uploadCyAsset(apiBase, cookie, workspaceId, projectId, {
    bytes: await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png')),
    fileName: 'subject.png',
    name: '合成主体',
    contentType: 'image/png',
    category: 'image',
    purpose: 'reference',
  })
  const template = await createExternalTemplate(services, {
    name: '整组确认',
    snapshot: animationTemplateSnapshot('整组确认'),
  })
  const response = await fetch(animationsUrl(services, projectId, '/snapshots'), {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      template,
      asset: { assetId, versionId },
      output: { width: 160, height: 90, fps: 2, frames: 20 },
    }),
  })
  assert.equal(response.status, 201, await response.text())
}

async function regenerateAndReopen(page: Page) {
  const proposal = page.getByTestId('reference-proposal-detail')
  const first = await proposal.getAttribute('data-proposal-id')
  assert.ok(first)
  await page.getByTestId('reference-generate-proposal').click()
  await expect(proposal).not.toHaveAttribute('data-proposal-id', first)
  const second = await proposal.getAttribute('data-proposal-id')
  assert.ok(second)
  await page.reload()
  await expect(proposal).toHaveAttribute('data-proposal-id', second)
}

async function captureSample(page: Page) {
  const byId = (id: string) => page.getByTestId(id)
  await byId('edit-sample-video').evaluate(async (node) => {
    if (!(node instanceof HTMLVideoElement)) throw new Error('样片播放器不存在')
    await new Promise<void>((resolve, reject) => {
      node.addEventListener('seeked', () => resolve(), { once: true })
      node.addEventListener('error', () => reject(new Error('样片无法播放')), { once: true })
      node.currentTime = 1
    })
  })
  await byId('edit-sample-artifact').screenshot({ path: resolve(dir, 'sample.png') })
}

async function confirmGroup(page: Page) {
  const byId = (id: string) => page.getByTestId(id)
  await byId('edit-create-button').click()
  await expect(byId('edit-candidate')).toHaveCount(3)
  await expect(byId('edit-frame-toggle')).toHaveCount(0)
  await expect(byId('edit-candidates-panel')).toContainText('参考片关键帧 · 0.5–2.5 秒')
  const image = byId('edit-frame-image').first()
  await expect(image).toHaveJSProperty('complete', true)
  assert.ok(
    await image.evaluate(
      (node) => node instanceof HTMLImageElement && Math.abs(node.width / node.height - 16 / 9) < 0.02,
    ),
  )
  await expect(byId('edit-confirm-screenshots')).toContainText('确认整组')
  const initial = await byId('edit-candidate').last().getAttribute('data-index')
  await byId('edit-rechoose-button').click()
  await expect(byId('edit-detail')).toHaveAttribute('data-version', '2')
  assert.notEqual(await byId('edit-candidate').last().getAttribute('data-index'), initial)
  await page.reload()
  await expect(byId('edit-detail')).toHaveAttribute('data-version', '2')
  await byId('edit-candidates-panel').screenshot({ path: resolve(dir, 'group.png') })
  await byId('edit-confirm-screenshots').click()
  await expect(byId('edit-error').or(byId('edit-locked-summary'))).toBeVisible({ timeout: 30000 })
  await expect(byId('edit-error')).toHaveCount(0)
  await expect(byId('edit-detail')).toHaveAttribute('data-stage', 'sample', { timeout: 30000 })
  await expect(byId('edit-locked-summary')).toContainText('#1、#2、#4')
}
const dir = resolve(root, '.cache/proposal35')
test('CY-005 变更区间后不能误用旧分析，五帧方案重开仍绑定同一素材版本', { timeout: 100000 }, async () => {
  const services = await startReferenceWithBrowser()
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, [
        new URL(services.platform.url).origin,
      ])
      await openReference(page, services)
      const byId = (id: string) => page.getByTestId(id)
      const asset = services.videoA
      const key = asset.assetId + ':' + asset.versionId
      await byId('reference-asset-select').selectOption(key)
      await byId('reference-analyze').click()
      await expect(byId('reference-generate-proposal')).toBeEnabled({ timeout: 15000 })
      await byId('reference-end-seconds').fill('2.5')
      await expect(byId('reference-generate-proposal')).toBeDisabled()
      await byId('reference-analyze-proposal').click()
      await expect(byId('reference-frame')).toHaveCount(5, { timeout: 15000 })
      await page.reload()
      await expect(byId('reference-asset-select')).toHaveValue(key)
      await expect(byId('reference-end-seconds')).toHaveValue('2.5')
      await expect(byId('reference-frame')).toHaveCount(5)
      await expect(byId('reference-frame').last()).toHaveAttribute('data-fraction', '0.92')
      await byId('reference-generate-proposal').click()
      await expect(byId('reference-proposal-source')).toHaveAttribute('data-frame-count', '5', {
        timeout: 15000,
      })
      await mkdir(dir, { recursive: true })
      await byId('reference-frames-panel').screenshot({ path: resolve(dir, 'frames.png') })
      await byId('reference-asset-select').selectOption(
        services.videoB.assetId + ':' + services.videoB.versionId,
      )
      await expect(byId('reference-generate-proposal')).toBeDisabled()
      await byId('reference-asset-select').selectOption(key)
      await regenerateAndReopen(page)
      await seedInput(services)
      await byId('reference-activate').click()
      await byId('reference-to-sample').click()
      await confirmGroup(page)
      assert.deepEqual(blocked, [])
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
})

test(
  'CY-006 从已启用提案带入审批，按冻结素材预览三案，换方案后确认 B 并恢复样片',
  { timeout: 110000 },
  async () => {
    const services = await startEditApprovalWebServices()
    try {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
        const blocked: string[] = []
        await blockExternal(page, new URL(services.webBase).origin, blocked, [
          new URL(services.platform.url).origin,
        ])
        const byId = (id: string) => page.getByTestId(id)
        await page.goto(services.webBase + '/login')
        await byId('login-email').fill(services.email)
        await byId('login-password').fill(services.password)
        await byId('login-submit').click()
        await expect(page).toHaveURL(/\/workbench$/u)
        await page.goto(
          services.webBase +
            '/workbench/cy/projects/' +
            services.projectId +
            '/reference-proposals?workspaceId=' +
            services.workspaceId,
        )
        await expect(byId('reference-proposal-detail')).toHaveAttribute('data-active', 'true')
        await expect(byId('reference-to-sample')).toBeVisible()
        await byId('reference-to-sample').click()
        await expect(byId('edit-options-proposal-select')).toHaveValue(services.proposalId)
        await byId('edit-options-snapshot-select').selectOption(services.snapshotId)
        await expect(byId('edit-input-asset')).toContainText('rounded.png')
        await byId('edit-create-button').click()
        await expect(byId('edit-layout-preview')).toHaveCount(3)
        await expect(byId('edit-layout-preview').first().locator('img')).toHaveJSProperty('complete', true)
        assert.ok(
          await byId('edit-layout-preview')
            .first()
            .locator('img')
            .evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
        )
        await byId('edit-rechoose-button').click()
        await expect(byId('edit-detail')).toHaveAttribute('data-version', '2')
        await mkdir(dir, { recursive: true })
        await byId('edit-candidates-panel').screenshot({ path: resolve(dir, 'layouts.png') })
        await byId('edit-select-layout').nth(1).click()
        await expect(byId('edit-detail')).toHaveAttribute('data-stage', 'sample', { timeout: 45000 })
        await page.reload()
        await expect(byId('edit-locked-summary')).toContainText('排版 B')
        await expect(byId('edit-sample-verification')).toHaveAttribute('data-ok', 'true')
        await captureSample(page)
        assert.deepEqual(blocked, [])
      } finally {
        await browser.close()
      }
    } finally {
      await services.close()
    }
  },
)
