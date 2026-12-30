import { screenshot } from './identity-web-support.mts'
import { expect, type Page, type Locator } from '@playwright/test'
export async function verifyToggle(page: Page, id: string, label: string, autocomplete: string) {
  const input = page.getByTestId(id)
  const value = await input.inputValue()
  await expect(input).toHaveAttribute('type', 'password')
  await expect(input).toHaveAttribute('autocomplete', autocomplete)
  await page.getByRole('button', { name: '显示' + label, exact: true }).click({ timeout: 4000 })
  await expect(input).toHaveAttribute('type', 'text')
  await expect(input).toHaveValue(value)
  await page.getByRole('button', { name: '隐藏' + label, exact: true }).press('Space')
  await expect(input).toHaveAttribute('type', 'password')
  await expect(input).toHaveValue(value)
}
export async function verifyMismatch(page: Page, id: string, value: string, submit: Locator) {
  const writes: string[] = []
  const track = (r: import('@playwright/test').Request) => {
    if (r.method() === 'POST') writes.push(r.method())
  }
  page.on('request', track)
  const input = page.getByTestId(id)
  const confirm = page.getByLabel('确认密码', { exact: true })
  await expect(submit).toBeDisabled()
  await confirm.fill(value + 'x')
  await verifyToggle(page, id + '-confirm', '确认密码', 'new-password')
  await expect(input).toHaveAttribute('type', 'password')
  await expect(confirm).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('两次输入的密码不一致')).toBeVisible()
  await expect(submit).toBeDisabled()
  await screenshot(page, id + '-mismatch.png')
  await confirm.press('Enter')
  await confirm.fill(value)
  await expect(submit).toBeEnabled()
  await input.fill(value + 'y')
  await expect(submit).toBeDisabled()
  await input.fill(value)
  await expect(page.getByText('两次输入的密码不一致')).toHaveCount(0)
  await expect(submit).toBeEnabled()
  page.off('request', track)
  expect(writes).toEqual([])
}
