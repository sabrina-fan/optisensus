import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'

test.beforeEach(async ({ page }) => {
  const origin = 'http://127.0.0.1:8080'
  await blockExternal(page, origin, [])
  await page.route(origin + '/audit', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="zh"><style>
      summary, a { display: block; width: 140px; height: 32px }
      .stack { position: relative }
      .cover { position: absolute; inset: 0 }
    </style><h1>控件审计</h1>
    <details><summary>更多创作</summary>
      <a href="#editor" data-testid="unnamed"></a>
      <div class="stack"><button>保存</button><div class="cover">浮层</div></div>
    </details>
    <details><summary>横向溢出</summary><button style="width:110vw">导出</button></details>
    <details><summary>左侧越界</summary><button style="margin-left:-30px">重试</button></details>
    <details><summary>检查摘要</summary><details><summary data-testid="empty"></summary></details></details>
    </html>`,
    }),
  )
  await page.goto(origin + '/audit')
})

test('UI-001 收起时只审计可见控件', async ({ page }) => {
  await assertPageHealthy(page, '收起')
})

test('UI-001 展开后仍报告无名链接和被遮挡的按钮', async ({ page }) => {
  await page.getByText('更多创作').press('Enter')
  await expect(assertPageHealthy(page, '展开')).rejects.toMatchObject({
    actual: expect.arrayContaining([
      '缺少可访问名称: <a#unnamed>',
      '控件被遮挡: <button "保存"> 命中 <div "浮层">',
    ]),
  })
})

test('UI-001 收起时仍报告可见的无名 summary', async ({ page }) => {
  await page.getByText('检查摘要').click()
  await expect(assertPageHealthy(page, '无名摘要')).rejects.toMatchObject({
    actual: expect.arrayContaining(['缺少可访问名称: <summary#empty>']),
  })
})

test('UI-001 展开后仍报告页面横向溢出', async ({ page }) => {
  await page.getByText('横向溢出').click()
  await expect(assertPageHealthy(page, '展开')).rejects.toThrow(/横向溢出/u)
})

test('UI-001 页面宽度正常时仍报告超出左边界的控件', async ({ page }) => {
  await page.getByText('左侧越界').click()
  await expect(assertPageHealthy(page, '左侧越界')).rejects.toMatchObject({
    actual: expect.arrayContaining([expect.stringContaining('横向超出视口: <button "重试">')]),
  })
})
