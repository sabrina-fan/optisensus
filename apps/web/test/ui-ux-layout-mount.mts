import { expect, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
export async function mount(page: Page, scene = 'editor') {
  await page.evaluate((scene) => {
    document.body.dataset.scene = scene
  }, scene)
  const entry = fileURLToPath(new URL('./ui-ux-layout-fixture.tsx', import.meta.url))
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } },
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('离线夹具构建失败')
  page.on('pageerror', (error) => {
    throw error
  })
  await page.route('**/*', (route) => route.abort())
  for (const item of result.output) {
    if (item.type === 'asset' && typeof item.source === 'string')
      await page.addStyleTag({ content: item.source })
  }
  for (const item of result.output)
    if (item.type === 'chunk') await page.addScriptTag({ content: item.code, type: 'module' })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
