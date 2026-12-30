import { expect, test } from '@playwright/test'
import { openModelSettings as openSettings } from './business-fields-shared-models-fixture.mts'

test('SH-004 跨台重开默认模型，保存零值，清除后恢复目录默认值', async ({ page }, info) => {
  const { open, writes, blocked } = await openSettings(page)
  await open('/cy/admin')
  const form = page.getByTestId('model-selection-form')
  const tokens = form.getByTestId('model-param-max_tokens')
  const temperature = form.getByTestId('model-param-temperature')
  await expect(tokens).toHaveValue('321')
  await tokens.fill('768')
  await temperature.fill('0')
  await page.getByTestId('model-selection-save').evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  await expect(page.getByTestId('model-selection-row')).toContainText('"max_tokens":768')
  expect(writes).toEqual([
    { profileKey: 'shared-chat', defaultParameters: { max_tokens: 768, temperature: 0 } },
  ])
  await open('/jm/viewer')
  await expect(page.getByTestId('model-settings-role-hint')).toBeVisible()
  await expect(form).toHaveCount(0)
  await expect(page.getByTestId('model-profile-default-shared-chat')).toBeVisible()
  await open('/cy/admin')
  await expect(tokens).toHaveValue('768')
  await expect(temperature).toHaveValue('0')
  await page.getByTestId('model-selection-panel').screenshot({ path: info.outputPath('settings.png') })
  await page.getByTestId('model-selection-reset-text.generate').click()
  await expect(page.getByTestId('model-selections-empty')).toBeVisible()
  await open('/cy/admin')
  await expect(tokens).toHaveValue('97')
  await expect(temperature).toHaveValue('0.5')
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual({})
  expect(blocked).toEqual([])
})

test('SH-004 普通成员单次参数和提示词只发一次，不修改工作台偏好', async ({ page }) => {
  const { open, writes, blocked } = await openSettings(page)
  await open('/cy/member')
  await expect(page.getByTestId('model-selection-form')).toHaveCount(0)
  await page.getByTestId('model-profile-radio-shared-chat').check()
  const form = page.getByTestId('model-invocation-form')
  await form.getByTestId('model-param-max_tokens').fill('512')
  await form.getByTestId('model-param-temperature').fill('0.8')
  await form.getByTestId('model-invocation-input').fill('{"prompt":"海岸"}')
  await form.getByTestId('model-invocation-submit').evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  await expect(page.getByTestId('model-invocation-output')).toContainText('合成回执：海岸')
  expect(writes).toEqual([
    {
      purpose: 'text.generate',
      profileKey: 'shared-chat',
      parameters: { max_tokens: 512, temperature: 0.8 },
      input: { prompt: '海岸' },
      idempotencyKey: expect.any(String),
    },
  ])
  await open('/cy/admin')
  const selection = page.getByTestId('model-selection-form')
  await expect(selection.getByTestId('model-param-max_tokens')).toHaveValue('321')
  await expect(selection.getByTestId('model-param-temperature')).toHaveValue('0.2')
  expect(blocked).toEqual([])
})
