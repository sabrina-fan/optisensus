import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createSnapshotOne,
  openAnimation,
  reloadAndVerifyFrozen,
  renderFinalAndVerifyConsistency,
  renderPreview,
  updateTemplateAndRefresh,
  verifyRenderResult,
} from './support/cy-003-animation-flow.mts'
import {
  createSnapshotTwoAndCheckRetention,
  rejectForbiddenRecipe,
} from './support/cy-003-animation-retention.mts'
import { startAnimationWebServices, type AnimationWebServices } from './support/animation-web-services.mts'

async function runAnimationFlow(
  page: Page,
  services: AnimationWebServices,
  blocked: string[],
): Promise<void> {
  await openAnimation(page, services)
  const snapshotOne = await createSnapshotOne(page, services)
  const previewSha = await renderPreview(page)
  await verifyRenderResult(page, 'preview')
  await updateTemplateAndRefresh(page, services)
  await renderFinalAndVerifyConsistency(page, previewSha, snapshotOne.templateHash, services)
  await verifyRenderResult(page, 'final')
  await reloadAndVerifyFrozen(page, previewSha, snapshotOne.templateHash)
  await rejectForbiddenRecipe(page, services)
  await createSnapshotTwoAndCheckRetention(page, services, {
    snapshotId: snapshotOne.snapshotId,
    digest: snapshotOne.digest,
    previewSha,
  })
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('animation-error')).toHaveCount(0)
  await expect(page.getByTestId('animation-load-error')).toHaveCount(0)
  await expect(page.getByTestId('animation-loading')).toHaveCount(0)
  await expect(page.getByTestId('animation-consistency')).toHaveAttribute('data-state', 'ok')
}

test(
  'CY-003 代码动画：同一快照预览与正式渲染一致，改模板不改变旧结果，未授权配方不执行',
  { timeout: 240000 },
  async () => {
    const services = await startAnimationWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runAnimationFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
