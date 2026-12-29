import { expect, test } from '@playwright/test'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openJm015Workspace } from './support/jm-015-web-flow.mts'

let services: NarrationWebServices

test.beforeAll(async () => {
  services = await startNarrationWebServices({ screenshotDir: test.info().outputPath('privacy') })
})

test.afterAll(async () => {
  await services?.close()
})

for (const writable of [true, false]) {
  const name = writable ? 'JM-001 所有者' : 'JM-001 只读成员'
  test(name + ' 可核对账号，口播首屏和组件响应不下发内部身份', async ({ page }, info) => {
    const document = page.waitForResponse(
      (response) =>
        response.request().resourceType() === 'document' && response.url().includes('/workbench/jm/'),
    )
    const { blocked } = await openJm015Workspace(page, services, writable)
    const html = await document
    expect(html.status()).toBe(200)
    const flight = await page.request.get(html.url() + '&_rsc', { headers: { RSC: '1' }, maxRedirects: 0 })
    expect(flight.headers()['content-type']).toContain('text/x-component')
    const email = writable ? services.email : services.viewerEmail
    const chip = page.locator('.os-user')
    await chip.press('Enter')
    await expect(page.getByTestId('workbench-account-name')).toHaveText(name)
    await expect(page.getByTestId('workbench-account-email')).toHaveText(email)
    await page.screenshot({ path: info.outputPath('account.png') })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('workbench-account-details')).toBeHidden()
    expect(blocked).toEqual([])
    for (const response of [html, flight]) {
      const body = await response.text()
      expect(body).toContain(email)
      for (const hidden of [services.ownerUserId, services.viewerUserId, services.namespace]) {
        expect(body.includes(hidden), response.headers()['content-type']).toBe(false)
      }
    }
  })
}
