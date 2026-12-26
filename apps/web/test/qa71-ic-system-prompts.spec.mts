import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAs, openModelSettingsDirect } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'

test('SH-004 无限画布模型设置保存、重开、清空及成员只读', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAs(page, services)
    await openModelSettingsDirect(page, services, 'ic', 'owner')
    const panel = page.getByRole('region', { name: '无限画布系统提示词' })
    const fields = panel.getByRole('textbox')
    const save = panel.getByRole('button', { name: '保存系统提示词' })
    await expect(fields).toHaveCount(5)
    const samples = [
      '  保留纸张纹理  ',
      '镜头缓慢前移',
      '先列要点\n再给示例',
      '逐步检查输入',
      '用中文说明变量',
    ]
    for (const [index, value] of samples.entries()) {
      await expect(fields.nth(index)).toHaveValue('')
      await fields.nth(index).fill(value)
    }
    await save.click()
    await expect(panel.getByRole('status')).toHaveText('系统提示词已保存')
    await page.reload()
    for (const [index, value] of samples.entries()) await expect(fields.nth(index)).toHaveValue(value)
    await panel.screenshot({ path: resolve(root, '.cache/qa71/reopened.png') })
    await fields.first().fill('')
    await save.click()
    await expect(panel.getByRole('status')).toHaveText('系统提示词已保存')
    await openModelSettingsDirect(page, services, 'cy', 'owner')
    await expect(panel).toHaveCount(0)
    await page.context().clearCookies()
    await loginAs(page, services, services.memberEmail)
    await openModelSettingsDirect(page, services, 'ic', 'member')
    await expect(fields.first()).toHaveValue('')
    await expect(fields.last()).toHaveValue('用中文说明变量')
    await expect(panel.locator('textarea[readonly]')).toHaveCount(5)
    await expect(save).toHaveCount(0)
    await panel.screenshot({ path: resolve(root, '.cache/qa71/member.png') })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
