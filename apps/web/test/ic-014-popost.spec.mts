import { revokeEntitlement } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { popostBasePath } from '../lib/popost-client.ts'
import { scenesFlow } from './support/ic-014-scenes-flow.mts'
import { htmlScenes } from './support/ic-014-scenes-html.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { createPopostThroughUi, openPopostPage } from './support/ic-014-popost-ui.mts'
import { test, expect } from '@playwright/test'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import {
  runFontFailureAndRecoveryFlow,
  runViewerReadonlyFlow,
} from './support/ic-014-popost-failure-flow.mts'
import { runMixRenderRerenderFlow } from './support/ic-014-popost-flow.mts'
import {
  IC014_EMAIL,
  IC014_VIEWER_EMAIL,
  setupPopostRuntime,
  type PopostRuntime,
} from './support/ic-014-popost-runtime.mts'

let runtime: PopostRuntime

test.beforeAll(async () => {
  runtime = await setupPopostRuntime()
})

test.afterAll(async () => {
  await runtime?.close()
})

test('IC-014 场景编排、混合旁白预览、MP-007-P 内部许可渲染打包与换旁白重渲染', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runMixRenderRerenderFlow(page, runtime),
  })
})

test('IC-014 缺字体阻断不发布错误成片、修正后自研引擎恢复与只读角色', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runFontFailureAndRecoveryFlow(page, runtime),
  })
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_VIEWER_EMAIL,
    run: async ({ page }) => runViewerReadonlyFlow(page, runtime),
  })
})

test('场景编辑工具与预览切换宽度后保留当前镜头和草稿', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => {
      await openPopostPage(page, runtime)
      const preview = page.getByRole('region', { name: '分镜草稿预览' })
      await preview.getByRole('button', { name: '下一镜' }).press('Enter')
      const heading = page.getByTestId('popost-scene-1-heading')
      await heading.fill('晚霞与海岸')
      await heading.press('ControlOrMeta+a')
      await heading.press('ArrowLeft')
      await heading.press('Shift+ArrowRight')
      const selection = () =>
        heading.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])
      expect(await selection()).toEqual([0, 1])
      await expect(preview).toContainText('02 / 02')
      await expect(
        page.getByRole('region', { name: '场景编辑工具' }).getByTestId('popost-scene-item').first(),
      ).toBeVisible({ timeout: 2000 })

      for await (const { width } of screenSizes(page)) {
        await page.evaluate(() => window.scrollTo(0, 0))
        await expect(heading).toBeInViewport()
        await expect(heading).toBeFocused()
        expect(await selection(), String(width)).toEqual([0, 1])
        await expect(preview).toBeInViewport()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await expect(preview).toContainText('02 / 02')
        await expect(heading).toHaveValue('晚霞与海岸')
        await expect(preview).toContainText('晚霞与海岸')
      }
    },
  })
})

test('IC-POPOST-SCENES HTML 同源保存、文案拆分与镜头移动交付', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => {
      await htmlScenes(page, runtime)
      await scenesFlow(page, runtime)
    },
  })
})

test('IC-POPOST-SCENES 新账号首拆、长行、草稿恢复与只读', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: runtime.member.email,
    run: async ({ page }) => {
      await openPopostPage(page, runtime)
      const text = page.getByTestId('popost-script-input')
      const line = '浪'.repeat(103) + '🌊' + '潮'.repeat(15)
      await text.fill('风帆 | 海风\n\n' + line)
      await page.getByRole('button', { name: '拆分文案' }).click()
      await expect(page.getByTestId('popost-scene-0-heading')).toHaveValue('风帆')
      await expect(page.getByTestId('popost-scene-1-body')).toHaveValue('浪'.repeat(103))
      await expect(page.getByTestId('popost-scene-2-heading')).toHaveValue('🌊' + '潮'.repeat(15))
      await text.fill('另一稿')
      page.once('dialog', (d) => d.accept())
      await page.getByRole('button', { name: '重新拆分' }).click()
      await expect(page.getByTestId('popost-scene-item')).toHaveCount(1)
      page.once('dialog', (d) => d.accept())
      await page.getByRole('button', { name: '恢复拆分前草稿' }).click()
      await expect(page.getByTestId('popost-scene-item')).toHaveCount(3)
      await expect(page.getByTestId('popost-project-item')).toHaveCount(0)
    },
  })
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_VIEWER_EMAIL,
    run: async ({ page }) => {
      await openPopostPage(page, runtime, false)
      for (const name of ['拆分文案', '前移', '后移'])
        await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
    },
  })
})

test('IC-POPOST-SCENES 切号和撤权后旧工程拒绝读取和重排保存', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page, context }) => {
      await openPopostPage(page, runtime)
      await createPopostThroughUi(page, '账号隔离')
      const project = page.getByTestId('popost-project-item').filter({ hasText: '账号隔离' })
      const id = await project.getAttribute('data-popost-id')
      const base = runtime.services.webBase + popostBasePath(runtime.workspaceId, runtime.projectId)
      const url = base + '/projects/' + id
      expect((await page.request.get(url)).status()).toBe(200)
      await context.clearCookies()
      await login(page, runtime.services.webBase, runtime.member.cookie)
      expect((await page.request.get(url)).status()).toBe(404)
      await page.getByRole('button', { name: '后移', exact: true }).click()
      const refused = page.waitForResponse((r) => r.url() === url && r.request().method() === 'PATCH')
      await page.getByTestId('popost-save-button').click()
      expect((await refused).status()).toBe(404)
      await openPopostPage(page, runtime)
      await expect(project).toHaveCount(0)
      await context.clearCookies()
      await login(page, runtime.services.webBase, runtime.owner.cookie)
      await openPopostPage(page, runtime)
      await expect(project).toHaveAttribute('data-latest-version', '1')
      await page.getByRole('button', { name: '后移', exact: true }).click()
      await revokeEntitlement(runtime.services.apiBase, runtime.owner.cookie, runtime.workspaceId, 'ic')
      const revoked = page.waitForResponse((r) => r.url() === url && r.request().method() === 'PATCH')
      await page.getByTestId('popost-save-button').click()
      expect((await revoked).status()).toBe(403)
      expect((await page.request.get(url)).status()).toBe(403)
      await page.reload()
      await expect(page.getByTestId('popost-editor-panel')).toHaveCount(0)
    },
  })
})
