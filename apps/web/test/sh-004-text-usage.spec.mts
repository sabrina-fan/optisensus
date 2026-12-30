import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAs, openModelSettingsDirect } from './support/sh-004-models-web-flow.mts'
import { refreshInvocation, submitInvocation } from './support/sh-004-models-web-member.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'

test('SH-004 普通成员无预算账户可用文本模型，账单与北京时间分项可以核对', async ({ page }, info) => {
  const modelId = 'chat-fixture'
  const profileKey = 'chat-active'
  const s = await startModelWebServices(modelId)
  try {
    const blocked: string[] = []
    let submitted = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/models/invocations')) submitted++
    })
    await blockExternal(page, s.webBase, blocked)
    const cfg = {
      provider: 'bailian',
      profileKey,
      modelId,
      parameters: {},
      usageShape: 'text-detail' as const,
    }
    seedLProfile(s.simulator, s.namespaces.ic, cfg)
    seedLProfile(s.simulator, s.namespaces.ic, { ...cfg, profileKey: 'different', modelId: 'different' })
    await loginAs(page, s, s.memberEmail)
    await openModelSettingsDirect(page, s, 'ic', 'member')
    await expect(page.getByTestId('model-profile-radio-different')).toHaveCount(0)
    const receipt = await submitInvocation(page, {
      profileKey,
      inputText: JSON.stringify({ prompt: '请只回复测试完成' }),
    })
    await refreshInvocation(page, receipt.invocationId)
    await verifyReceipt(page, info)
    await page.context().clearCookies()
    await loginAs(page, s)
    await page.goto(
      s.webBase + '/workbench/admin?workspaceId=' + s.workspaceId + '&workbench=ic&section=usage',
    )
    const row = page.getByTestId('admin-text-usage')
    await expect(row).toContainText('56 Token')
    await expect(row).toContainText('估算 0.000095 元')
    await expect(row).toContainText('实扣待核对')
    await expect(page.getByTestId('admin-usage-counts')).toContainText('预算账户 0')
    await row.screenshot({ path: info.outputPath('cost.png') })
    expect(submitted).toBe(1)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function verifyReceipt(page: Page, info: TestInfo) {
  const meter = page.getByTestId('model-text-meter')
  for (const value of [
    '输入 43',
    '缓存命中 0',
    '未命中 43',
    '输出 13',
    '思考 10',
    '非思考 3',
    '合计 56 Token',
    '13:00:00',
    '北京时间',
    '闲时',
    '估算 0.000095 元',
    '待核对',
  ])
    await expect(meter).toContainText(value)
  await meter.locator('summary').click()
  await expect(meter).toContainText('text-fixture-01')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => meter.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
    await page
      .getByTestId('model-invocation-item')
      .screenshot({ path: info.outputPath('receipt-' + width + '.png') })
  }
}
