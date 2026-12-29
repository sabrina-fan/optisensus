import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'
import { canvasFixtureDocument } from '../../api/test/support/canvas-http-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
} from './support/permissions-web-api.mts'

// 只挂载独立缩略组件，列表走正式 Web 代理，点击进入正式画布页。
async function mount(page: Page, base: string, workspace: string) {
  const entry = resolve('test/layout-entry.tsx')
  const source = `
    import {createRoot} from 'react-dom/client'
    import {listCanvases} from '../lib/canvas-archive-client.ts'
    import {CanvasLayoutPreview} from '../app/workbench/ic-start/CanvasLayoutPreview.tsx'
    const workspace=${JSON.stringify(workspace)}
    const result=await listCanvases(workspace,{includeLayout:true})
    if(result.ok) createRoot(document.body).render(result.value.map(canvas=>
      <a key={canvas.id} href={'/ic-001/canvas?'+new URLSearchParams({workspaceId:workspace,canvasId:canvas.id})}>
        <CanvasLayoutPreview canvas={canvas}/>{canvas.name}
      </a>))
  `
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'layout-entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('构建失败')
  const js = result.output.find((item) => item.type === 'chunk')
  const css = result.output.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'))
  if (!js || css?.type !== 'asset') throw Error('缺少缩略组件产物')
  const url = base + '/layout-preview-fixture'
  await page.route(url + '.js', (route) => route.fulfill({ contentType: 'text/javascript', body: js.code }))
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><style>:root{--os-color-accent:#436685;--os-color-surface-muted:#edf2f7}a{display:flex;align-items:center;gap:12px;margin:14px;color:#233743}${String(css.source)}</style><body><script type="module" src="/layout-preview-fixture.js"></script>`,
    }),
  )
  await page.goto(url)
}

test('IC-001 同路径一次 GET 绘制已存几何，空白无图，原链接键盘重开', async ({ page }, info) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = services
    await blockExternal(page, webBase, blocked)
    const owner = await createSessionAccount(apiBase, 'preview@example.test', '预览')
    const workspace = await createWorkspace(apiBase, owner.email, '缩略测试')
    await grantEntitlement(apiBase, owner.cookie, workspace, 'ic')
    const path = '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases'
    const document = canvasFixtureDocument()
    document.nodes.forEach((node, i) => {
      node.position = { x: (i % 2) * 750 - 300, y: Math.floor(i / 2) * 360 }
    })
    const create = async (name: string, doc?: unknown) => {
      const response = await permissionApiRequest(apiBase, path, {
        method: 'POST',
        cookie: owner.cookie,
        body: { name, document: doc },
      })
      expect(response.status).toBe(201)
      return (response.body.canvas as { id: string }).id
    }
    const id = await create('分镜剪辑', document)
    await create('空白草稿')
    const split = owner.cookie.indexOf('=')
    await page
      .context()
      .addCookies([
        { name: owner.cookie.slice(0, split), value: owner.cookie.slice(split + 1), url: webBase },
      ])
    const calls: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/api/')) calls.push(r.method() + ' ' + r.url())
    })
    await mount(page, webBase, workspace)
    const link = page.getByRole('link', { name: '分镜剪辑' })
    await expect(link.locator('svg[aria-hidden=true] rect')).toHaveCount(document.nodes.length)
    await expect(link.locator('line')).toHaveCount(2)
    await expect(page.getByRole('link', { name: '空白草稿' }).locator('svg')).toHaveCount(0)
    expect(calls).toEqual(['GET ' + webBase + '/api/ic/canvas/' + workspace + '/canvases'])
    await page.screenshot({
      path: info.outputPath('layout.png'),
      clip: { x: 0, y: 0, width: 320, height: 128 },
    })
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
    await expect(page.getByTestId('board')).toBeVisible()
    await page.screenshot({ path: info.outputPath('opened.png') })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
