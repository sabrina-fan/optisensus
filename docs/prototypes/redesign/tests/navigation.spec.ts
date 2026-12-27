import { test, expect } from '@playwright/test'
import { watchPage } from './helpers.ts'

const workspace = new URL('../workspace.html#login', import.meta.url).href
const destinations = [
  '人物与音色素材库', '平台登录与模型授权', '从对标视频提取', '语速校准与均衡分段',
  '分镜与提示词', '行程安排', '服装与场景', '积分预算', '检查素材与报价',
  '中断恢复与停止', '复核片段', '复核片段', '视频合成与保存', '模板复用与剪辑草稿', '任务回收站',
]

test('密码重置申请提交后可以返回登录，再由管理员审核', async ({ page }) => {
  const watcher = watchPage(page)
  await page.goto(workspace)
  await page.getByRole('button', { name: /忘记密码/ }).click()
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByRole('heading', { name: '等待管理员审核' })).toBeVisible()
  await page.getByRole('button', { name: '返回登录' }).click()
  await expect(page.getByRole('heading', { name: '登录工作台' })).toBeVisible()
  await page.getByRole('radio', { name: '管理员体验' }).check()
  await page.getByRole('button', { name: /^登录/ }).click()
  await page.getByRole('link', { name: '管理后台', exact: true }).click()
  await page.getByRole('button', { name: '通过', exact: true }).click()
  await expect(page.getByText('已通过', { exact: true })).toBeVisible()
  expect(watcher).toEqual({ errors: [], external: [] })
})

for (const [index, title] of destinations.entries()) {
  const id = 'JM-' + String(index + 2).padStart(3, '0')
  test(id + ' 从功能导航直达' + title, async ({ page }) => {
    const watcher = watchPage(page)
    await page.goto(new URL('../cy.html#home', import.meta.url).href)
    await page.getByRole('button', { name: '功能导航' }).click()
    await page.getByRole('button', { name: new RegExp(id) }).click()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible({ timeout: 2200 })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: title, exact: true })).not.toBeVisible()
    expect(watcher).toEqual({ errors: [], external: [] })
  })
}
