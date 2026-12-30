import { expect, test, type Page } from '@playwright/test'
import { canvasArchive } from '../../api/test/support/canvas-archive-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { UI001_VIEWPORTS } from './support/ui-001-catalog.mts'
import { capture, readable, directory } from './support/qa-business-visual.mts'
import { startEditorWebServices } from './support/editor-web-services.mts'
import { openEditor, initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { loginNarration, waitNarrationPage, createDraft } from './support/jm-001-narration-web-flow.mts'

async function verifyCanvas(page: Page, mode: string, theme: 'light' | 'dark'): Promise<void> {
  const services = await startWebServices()
  try {
    const email = 'visual-ic@example.test'
    const account = await createSessionAccount(services.apiBase, email, '合成画布用户')
    const workspace = await createWorkspace(services.apiBase, email, '画布空间')
    await grantEntitlement(services.apiBase, account.cookie, workspace, 'ic')
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginBrowserAccount(page, services.webBase, email)
    await page.goto(services.webBase + '/ic-001/canvas')
    await page
      .getByTestId('archive-file-input')
      .setInputFiles({ name: 'canvas.zip', mimeType: 'application/zip', buffer: canvasArchive() })
    await page.getByTestId('archive-import-button').click()
    await expect(page.getByTestId('canvas-node-count')).toHaveText('6')
    const generation = page.getByTestId('canvas-node-generation')
    const picker = generation.getByRole('combobox', { name: '生成节点' })
    await expect(picker).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const card = await generation.boundingBox()
    const field = await picker.boundingBox()
    expect(card && field && field.x >= card.x && field.x + field.width <= card.x + card.width).toBe(true)
    await page.getByLabel('画布名称').fill('湖边走读 · 分镜')
    const button = page.getByRole('button', { name: '重命名' })
    await capture(page, 'ic-' + mode, page.getByTestId('canvas-detail-name'), theme)
    await readable(button)
    await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await button.press('Enter')
    await expect(page.getByTestId('canvas-detail-name')).toHaveText('湖边走读 · 分镜')
    await expect(page.getByTestId('canvas-version')).toHaveText('v2')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

for (const viewport of Object.values(UI001_VIEWPORTS)) {
  for (const theme of ['light', 'dark'] as const) {
    const mode = theme + '-' + viewport.name
    test.describe(mode, () => {
      test.use({ viewport, colorScheme: theme })
      test('IC-001-B 导入画布并重命名', async ({ page }) => {
        await verifyCanvas(page, mode, theme)
      })

      test('CY-001 初始化带字幕的时间线并加载预览', async ({ page }) => {
        const services = await startEditorWebServices()
        try {
          const blocked: string[] = []
          await blockExternal(page, services.webBase, blocked, [
            new URL(services.platform.url).origin,
            new URL(services.simulator.url).origin,
          ])
          await openEditor(page, services)
          await readable(page.getByRole('button', { name: '初始化版本 0' }))
          await initializeRevisionZero(page)
          await waitReadyPreview(page)
          await capture(page, 'cy-' + mode, page.getByTestId('editor-preview-title'), theme)
          expect(blocked).toEqual([])
        } finally {
          await services.close()
        }
      })

      test('JM-001 编辑口播并保存草稿', async ({ page }) => {
        const services = await startNarrationWebServices({ screenshotDir: directory })
        try {
          const blocked: string[] = []
          await blockExternal(page, services.webBase, blocked)
          await loginNarration(page, services)
          await page.goto(services.webBase + '/workbench/jm?workspaceId=' + services.workspaceId)
          await page.getByTestId('detail-jm-narration-link').click()
          await waitNarrationPage(page, services, true)
          await readable(page.getByRole('button', { name: '保存草稿' }))
          await createDraft(page)
          const script = page.getByTestId('narration-task-script')
          await expect(script).toHaveValue('合成口播文案第一版')
          await expect(script).toHaveAccessibleName('口播文案')
          await expect(script).toBeEditable()
          await expect(page.getByTestId('narration-budget-status')).toBeVisible()
          const heading = page.getByRole('heading', { name: '分镜 1 段', exact: true })
          await expect(heading).toBeVisible()
          await capture(page, 'jm-' + mode, heading, theme)
          await expect(script).toBeInViewport({ ratio: 1 })
          expect(blocked).toEqual([])
        } finally {
          await services.close()
        }
      })
    })
  }
}
