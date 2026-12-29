import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { setRoutes, type Capture } from './support/ic-013-hypit-routes.mts'
import { choosePersonalSource, openHypit } from './support/ic-013-hypit-flow.mts'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import { setupPopostRuntime, IC014_EMAIL } from './support/ic-014-popost-runtime.mts'
import { createPopostThroughUi, fillPopostName, openPopostPage } from './support/ic-014-popost-ui.mts'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  IC017_EMAIL,
  createCopyThroughApi,
  setupScriptVideoRuntime,
} from './support/ic-017-script-video-runtime.mts'
import { openScriptVideoPage } from './support/ic-017-script-video-ui.mts'

const WIDTHS = [390, 820, 1440] as const
const THEMES = ['light', 'dark'] as const
const phase = process.env.AUX_VISUAL_PHASE === 'before' ? 'before' : 'after'
const evidence = resolve(root, '.cache/ic-aux-pages-1229/screens', phase)

async function captureMatrix(page: Page, name: string): Promise<void> {
  await mkdir(evidence, { recursive: true })
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 })
      await page.evaluate(() => window.scrollTo(0, 0))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        animations: 'disabled',
        fullPage: true,
        path: resolve(evidence, `${name}-${theme}-${width}.png`),
      })
    }
  }
}

function countRequests(page: Page, pattern: RegExp): () => number {
  let count = 0
  page.on('request', (request) => {
    if (pattern.test(request.url())) count += 1
  })
  return () => count
}

test('IC aux Hypit 390/820/1440 双主题与请求计数保真', async ({ page }) => {
  test.setTimeout(180_000)
  const services = await startWebServices()
  try {
    const blocked: string[] = []
    const capture: Capture = { analyze: [], generate: [], lastProfile: '', popostWrites: 0 }
    await blockExternal(page, new URL(services.webBase).origin, blocked, [
      services.platformUrl,
      services.assets.url,
    ])
    await setRoutes(page, services.webBase, capture)
    await openHypit(page, services.apiBase, services.webBase, 'hypit-aux-layout@example.test', '保真矩阵空间')
    const requestCount = countRequests(page, /\/hypit(?:\.tsx)?(?:\/|$)/u)
    await choosePersonalSource(page)
    await page.getByLabel('改编目标').fill('保持既有布局与操作顺序')
    const beforeMatrix = requestCount()
    await page.setViewportSize({ width: 820, height: 1040 })
    await page.getByLabel('改编目标').focus()
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('改编目标')).not.toBeFocused()
    await captureMatrix(page, 'hypit')
    const afterMatrix = requestCount()
    expect(afterMatrix).toBe(beforeMatrix)
    await writeFile(
      resolve(evidence, 'hypit-requests.json'),
      JSON.stringify({ beforeMatrix, afterMatrix, blocked }, null, 2),
    )
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC aux Popost 390/820/1440 双主题与请求计数保真', async () => {
  test.setTimeout(180_000)
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_EMAIL,
      run: async ({ page, blocked }) => {
        const requestCount = countRequests(page, /\/api\/workbench\/.*\/popost(?:\/|$)/u)
        await openPopostPage(page, runtime)
        await fillPopostName(page, '保真矩阵工程')
        await createPopostThroughUi(page, '保真矩阵工程')
        const beforeMatrix = requestCount()
        await page.setViewportSize({ width: 820, height: 1040 })
        await page.getByTestId('popost-name-input').focus()
        await page.keyboard.press('Tab')
        await expect(page.getByTestId('popost-name-input')).not.toBeFocused()
        await captureMatrix(page, 'popost')
        const afterMatrix = requestCount()
        expect(afterMatrix).toBe(beforeMatrix)
        await writeFile(
          resolve(evidence, 'popost-requests.json'),
          JSON.stringify({ beforeMatrix, afterMatrix, blocked }, null, 2),
        )
      },
    })
  } finally {
    await runtime.close()
  }
})

test('IC aux Script Video 390/820/1440 双主题与请求计数保真', async () => {
  test.setTimeout(180_000)
  const runtime = await setupScriptVideoRuntime()
  try {
    await createCopyThroughApi(runtime, {
      requestKey: 'aux-layout-copy',
      name: '保真矩阵副本',
      sourceExampleId: 'pet-four-scripts',
    })
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page, blocked }) => {
        const requestCount = countRequests(page, /\/api\/workbench\/.*\/script-videos(?:\/|$)/u)
        await openScriptVideoPage(page, runtime)
        const beforeMatrix = requestCount()
        await page.setViewportSize({ width: 820, height: 1040 })
        await page.getByTestId('script-video-name-input').focus()
        await page.keyboard.press('Tab')
        await expect(page.getByTestId('script-video-scripts-text')).toBeFocused()
        await captureMatrix(page, 'script-video')
        const afterMatrix = requestCount()
        expect(afterMatrix).toBe(beforeMatrix)
        await writeFile(
          resolve(evidence, 'script-video-requests.json'),
          JSON.stringify({ beforeMatrix, afterMatrix, blocked }, null, 2),
        )
      },
    })
  } finally {
    await runtime.close()
  }
})
