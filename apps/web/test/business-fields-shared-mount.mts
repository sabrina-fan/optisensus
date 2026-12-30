import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { build } from 'vite'

export async function buildPanel(page: Page, entry: string) {
  const input = fileURLToPath(new URL('./business-fields-shared-entry.tsx', import.meta.url))
  const bundle = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'shared-entry',
        resolveId: (id) => (id === input ? id : null),
        load: (id) => (id === input ? entry : null),
      },
    ],
    build: { write: false, rolldownOptions: { input } },
  })
  if (Array.isArray(bundle) || !('output' in bundle)) throw Error('共享组件离线构建失败')
  const { output } = bundle
  return async function mount() {
    for (const item of output) {
      if (item.type === 'asset' && typeof item.source === 'string')
        await page.addStyleTag({ content: item.source })
      if (item.type === 'chunk') await page.addScriptTag({ content: item.code, type: 'module' })
    }
  }
}
