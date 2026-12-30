import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { buildPngScripts } from './business-ic-png-html-support.mts'

test('独立 HTML 重试保留请求号，拒绝串号响应', async ({ page }) => {
  const base = 'https://ic.invalid'
  const input = {
    workspaceId: 'ws',
    canvasId: 'canvas',
    nodeId: 'n',
    expectedVersion: 2,
    requestId: 'stable',
  }
  const html = await readFile(new URL('./support/ic-lib-node.html', import.meta.url), 'utf8')
  const scripts = await buildPngScripts()
  const calls: unknown[] = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== base) return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
    const body = scripts.get(url.pathname)
    if (body) return route.fulfill({ contentType: 'text/javascript', body })
    if (url.pathname !== '/api/workbench/workspaces/ws/workbenches/ic/canvas-library/canvas/nodes/n')
      return route.abort()
    calls.push(route.request().postDataJSON())
    return route.fulfill({
      status: 201,
      json: {
        ...input,
        status: 'ok',
        canvasVersion: 2,
        entryId: 'cae_text',
        version: null,
        requestId: calls.length === 1 ? 'other' : 'stable',
      },
    })
  })
  await page.goto(base + '/#' + encodeURIComponent(JSON.stringify(input)))
  const save = page.getByRole('button', { name: '存素材' })
  await save.click()
  await expect(page.locator('output')).toHaveText(/.+/u)
  await expect(page.locator('output')).not.toContainText('cae_text')
  await save.click()
  await expect(page.locator('output')).toContainText('cae_text')
  expect(calls).toEqual(Array(2).fill({ expectedVersion: 2, requestId: 'stable' }))
})
