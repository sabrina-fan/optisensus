import { expect, test } from '@playwright/test'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'

async function panelFixture() {
  const entry = fileURLToPath(new URL('./panel-fixture.tsx', import.meta.url))
  const source = `
    import { createRoot } from 'react-dom/client'
    import { ResizablePanel } from '@optisensus/ui'
    import {createElement as h} from 'react'
    createRoot(document.body).render(h('main',{style:{display:'flex'}},
      h(ResizablePanel,{title:'图层',defaultWidth:280},h('input',{'aria-label':'名称'})),
      h(ResizablePanel,{side:'right',title:'属性',defaultWidth:300,maxWidth:400},'尺寸')))`
  const result = await build({
    configFile: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    envFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'panel-fixture',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('面板样例构建失败')
  return result.output[0].code
}

test('UI-003 双侧面板拖动、反向取消、键盘限宽与折叠后保留输入', async ({ page }) => {
  page.setDefaultTimeout(4000)
  page.on('pageerror', (error) => {
    throw error
  })
  await page.route('**/*', (route) => route.abort())
  await page.addStyleTag({ path: '../../packages/ui/src/tokens.css' })
  await page.addStyleTag({ path: '../../packages/ui/src/styles.css' })
  await page.addScriptTag({ content: await panelFixture() })
  const left = page.getByRole('separator', { name: '调整图层宽度' })
  const right = page.getByRole('separator', { name: '调整属性宽度' })
  await page.getByLabel('名称').fill('片头')
  await left.hover()
  await page.mouse.down()
  await page.mouse.move(340, 60)
  await expect(left).not.toHaveAttribute('aria-valuenow', '280')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(left).toHaveAttribute('aria-valuenow', '280')
  await right.press('ArrowLeft')
  await expect(right).toHaveAttribute('aria-valuenow', '310')
  await right.press('End')
  await expect(right).toHaveAttribute('aria-valuenow', '400')
  await left.press('ArrowRight')
  await page.getByRole('button', { name: '折叠图层' }).click()
  await expect(left).toBeHidden()
  await page.getByRole('button', { name: '展开图层' }).click()
  await expect(left).toHaveAttribute('aria-valuenow', '290')
  await expect(page.getByLabel('名称')).toHaveValue('片头')
})
