import { expect, test } from '@playwright/test'
import { nodeHost } from './ic-node-html.mts'

test('IC-NODE-WRITEBACK HTML 重开仅恢复，按回执顺序显示成功版本并提示冲突', async ({ page }) => {
  const calls: unknown[] = []
  const extra = await nodeHost(
    page,
    '../lib/ic/canvas/node-writeback.ts',
    `
    <h1>连线生成</h1><output></output>
    <script type="module">
      import {nodeOrder} from '/entry.js'
      const {results,errors}=await nodeOrder('w','c',{action:'resume'})
      document.querySelector('output').textContent=[...results.map(row=>row.output),...errors].join(' · ')
    </script>`,
    async (route) => {
      const req = route.request()
      calls.push([req.method(), new URL(req.url()).pathname, req.postDataJSON()])
      await route.fulfill({
        json: {
          status: 'ok',
          results: [
            {
              id: 'job',
              status: 'succeeded',
              version: 4,
              outputs: [
                { assetId: 'a', versionId: 'v2' },
                { assetId: 'b', versionId: 'v1' },
              ],
            },
          ],
          errors: ['来源节点冲突'],
        },
      })
    },
  )
  await expect(page.locator('output')).toHaveText('v2、v1 · 来源节点冲突')
  expect(calls).toEqual([['POST', '/api/ic/canvas/w/canvases/c/node-orders', { action: 'resume' }]])
  expect(extra).toEqual([])
})

test('IC-NODE-WRITEBACK React 重新打开画布自动查单，无生成副作用', async ({ page }) => {
  const { nodePage } = await import('./ic-node-react.mts')
  const calls: unknown[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/node-orders') || req.url().endsWith('/generate')) calls.push(req.postDataJSON())
  })
  await nodePage(page, async (scene) => {
    await expect.poll(() => calls.length).toBeGreaterThan(0)
    const before = calls.length
    await page.reload()
    await expect.poll(() => calls.length).toBeGreaterThan(before)
    for (const request of calls) expect(request).toEqual({ action: 'resume' })
    expect((await scene.read()).nodes).toHaveLength(2)
    await page
      .getByTestId('canvas-node-generation')
      .screenshot({ path: '../../.cache/ic-node/writeback.png' })
  })
})
