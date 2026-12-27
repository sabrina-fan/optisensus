import { expect, type Page, type Route } from '@playwright/test'

type Scenario = 'expired' | 'revoked' | 'denied' | 'mismatched'
const platform = 'https://platform.test/v1/cos/grants/mock'
const secret = 'private-synthetic'
const rejection = { code: 'GRANT_REVOKED', message: platform + '?sig=' + secret, retryable: false }

async function issue(route: Route, scenario: Scenario) {
  const response = await route.fetch({ maxRedirects: 0 })
  if (scenario !== 'expired' && scenario !== 'revoked') return route.fulfill({ response })
  const json = (await response.json()) as { upload: Record<string, unknown> }
  json.upload.uploadGrant = {
    method: 'PUT',
    url: platform + '?sig=' + secret + '&transport=cos-direct-v1',
    expiresAt: new Date(Date.now() + (scenario === 'expired' ? -60000 : 300000)).toISOString(),
  }
  await route.fulfill({ response, json })
}

async function complete(route: Route, scenario: Scenario) {
  if (scenario === 'denied') return route.fulfill({ status: 403, json: rejection })
  const response = await route.fetch({ maxRedirects: 0 })
  const json = (await response.json()) as { upload: Record<string, unknown> }
  json.upload.libraryId = 'different-library'
  await route.fulfill({ response, json })
}

function intercept(page: Page) {
  const calls: string[] = []
  let scenario: Scenario = 'expired'
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() === 'PUT') calls.push('put')
    else if (url.href.startsWith(platform)) calls.push(url.searchParams.get('action') ?? 'unexpected')
    else if (url.pathname.includes('/jm/library/') && url.pathname.includes('/uploads'))
      calls.push(url.pathname.split('/').at(-1) ?? 'unknown')
  })
  return {
    async install() {
      await page.route('**/jm/library/*/uploads', (route) => issue(route, scenario))
      await page.route('**/jm/library/*/uploads/*/complete', (route) => complete(route, scenario))
      await page.route(platform + '**', (route) =>
        route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: rejection }),
      )
    },
    start(next: Scenario) {
      scenario = next
      calls.length = 0
    },
    calls,
  }
}

export async function verifyLibraryFailures(page: Page) {
  await page.getByRole('button', { name: '管理人物与音色' }).click()
  const dialog = page.getByRole('dialog', { name: '人物与音色素材库' })
  await dialog.getByLabel('新素材名称').fill('拒绝与回执核对')
  await dialog.getByRole('button', { name: '创建素材' }).click()
  await dialog
    .getByLabel('人物文件')
    .setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('abc') })
  const network = intercept(page)
  await network.install()
  for (const [scenario, message, expected] of [
    ['expired', /授权.*(无效|过期)/u, ['uploads']],
    ['revoked', /撤销|权限/u, ['uploads', 'prepare']],
    ['mismatched', /回执/u, ['uploads', 'put', 'complete']],
    ['denied', /权限|授权/u, ['uploads', 'put', 'complete']],
  ] as const) {
    network.start(scenario)
    const upload = dialog.getByRole('button', { name: '上传人物' })
    await upload.click()
    const alert = dialog.getByRole('alert')
    await expect(alert).toBeVisible()
    expect(message.test(await alert.innerText()), scenario).toBe(true)
    await expect(upload).toBeEnabled()
    await expect(dialog.getByRole('button', { name: '预览人物' })).toBeDisabled()
    expect(/private-synthetic|platform\.test|sig=/u.test(await dialog.innerText())).toBe(false)
    expect(network.calls).toEqual(expected)
  }
}
