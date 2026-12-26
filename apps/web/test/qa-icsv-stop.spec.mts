import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { holdReceipt } from '../../api/test/support/qa-icsv-receipt.mts'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  setupScriptVideoRuntime,
  IC017_EMAIL,
  IC017_SCRIPTS_TWO,
} from './support/ic-017-script-video-runtime.mts'
import {
  createCopyFromExample,
  openScriptVideoPage,
  editCopyFields,
  waitActionDone,
} from './support/ic-017-script-video-ui.mts'
import { root } from './support/identity-fixtures.mts'

test('IC-017 分镜送出后主动停止，保留已结算结果并阻止后续出片', async () => {
  const runtime = await setupScriptVideoRuntime()
  try {
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        await openScriptVideoPage(page, runtime)
        await createCopyFromExample(page, '合成演示 · 停止分镜')
        await editCopyFields(page, { scriptsText: IC017_SCRIPTS_TWO })
        await page.getByTestId('script-video-ai-storyboard').check()
        await page.getByTestId('script-video-auto-generate').check()
        const sim = runtime.services.modelSimulator
        const hold = holdReceipt(sim.url)
        const stop = page.getByTestId('script-video-stop')
        try {
          await page.getByTestId('script-video-save-button').click()
          await hold.ready
          await expect(stop).toBeEnabled({ timeout: 3000 })
          await page
            .getByTestId('script-video-stop-controls')
            .screenshot({ path: resolve(root, '.cache/qa48/stop-ready.png') })
          await stop.click()
          const note = page.getByTestId('script-video-stop-notice')
          await expect(note).toContainText('已请求停止')
          await expect(stop).toBeDisabled()
          await page
            .getByTestId('script-video-stop-controls')
            .screenshot({ path: resolve(root, '.cache/qa48/stop-requested.png') })
        } finally {
          hold.close()
        }
        await waitActionDone(page, 'save')
        const panel = page.getByTestId('script-video-tasks')
        await expect(panel.locator('[data-status=succeeded]')).toHaveCount(1)
        await expect(panel.locator('[data-status=stopped]')).toHaveCount(3)
        await expect(panel.getByTestId('script-video-retry-all')).toBeDisabled()
        await page.getByTestId('script-video-refresh-button').click()
        await expect(page.getByTestId('script-video-notice')).toContainText('已刷新副本到 v2')
        await expect(panel.locator('[data-status=stopped]')).toHaveCount(3)
        await panel.screenshot({ path: resolve(root, '.cache/qa48/stop-settled.png') })
        expect(sim.operations).toHaveLength(1)
      },
    })
  } finally {
    await runtime.close()
  }
})
