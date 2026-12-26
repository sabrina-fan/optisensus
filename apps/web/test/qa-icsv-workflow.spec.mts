import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { seedWorkflow, model } from '../../api/test/support/qa-icsv-workflow.mts'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import { setupScriptVideoRuntime, IC017_EMAIL } from './support/ic-017-script-video-runtime.mts'
import {
  createCopyFromExample,
  openScriptVideoPage,
  editCopyFields,
  waitActionDone,
} from './support/ic-017-script-video-ui.mts'
import { root } from './support/identity-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'

test('IC-017 仅展示发布且获准的工作流版本，保存后刷新恢复视频', async () => {
  const runtime = await setupScriptVideoRuntime()
  try {
    const sim = runtime.services.modelSimulator
    seedWorkflow(sim, runtime.namespace)
    await configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
      workspaceId: runtime.workspaceId,
      workbench: 'ic',
      model,
      operation: 'media.generate',
    })
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        await openScriptVideoPage(page, runtime)
        await createCopyFromExample(page, '合成演示 · 视频工作流')
        await editCopyFields(page, { scriptsText: '横屏 8 秒\n旁白：早安' })
        await page.getByTestId('script-video-auto-generate').check()
        const profile = page.getByTestId('script-video-video-profile')
        await profile.selectOption('scene-flow')
        const flow = page.getByLabel('视频工作流版本')
        await expect(flow.locator('option')).toHaveText(['请选择工作流版本', 'scene.cut · v2.1'])
        await flow.selectOption({ label: 'scene.cut · v2.1' })
        await profile.selectOption('video-default')
        await expect(flow.locator('option:checked')).toContainText('不可用')
        await profile.selectOption('scene-flow')
        await page.getByTestId('script-video-save-button').click()
        await waitActionDone(page, 'save')
        await page.getByTestId('script-video-refresh-button').click()
        await expect(page.getByTestId('script-video-notice')).toContainText('已刷新副本到 v2')
        await expect(flow.locator('option:checked')).toHaveText('scene.cut · v2.1')
        const tasks = page.getByTestId('script-video-tasks')
        await expect(tasks.locator('[data-status=succeeded]')).toHaveCount(1)
        expect(sim.operations.map((op) => op.kind)).toEqual(['submit', 'lookup'])
        expect(new Set(sim.operations.map((op) => op.invocationId)).size).toBe(1)
        await page
          .getByTestId('script-video-settings')
          .screenshot({ path: resolve(root, '.cache/qa67/workflow.png') })
        await tasks.screenshot({ path: resolve(root, '.cache/qa67/video.png') })
      },
    })
  } finally {
    await runtime.close()
  }
})
