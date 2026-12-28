import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Page, type Route } from '@playwright/test'
import { openProject } from './ic-005-migration.mts'
import { create, directorServices, owner } from './ic-005-services.mts'

async function edit(page: Page, before: string, after: string) {
  await page.getByTestId('canvas-director-right').click()
  const fov = page.getByTestId('camera-fov')
  await expect(fov).toHaveValue(before)
  await fov.fill(after)
  await expect(page.getByTestId('director-save-status')).toContainText('已保存')
}

async function closeWithDelayedRead(page: Page, id: string) {
  const url = '**/canvases/' + id
  let capture!: (route: Route) => void
  const held = new Promise<Route>((resolve) => {
    capture = resolve
  })
  await page.route(url, capture, { times: 1 })
  await page.getByTestId('director-close').click()
  const route = await held
  const response = await route.fetch()
  return async () => {
    const finished = page.waitForEvent('requestfinished', (r) => r === route.request())
    await route.fulfill({ response })
    await finished
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  }
}

test('IC-005 关闭导演台的迟到回读不会切回旧画布或覆盖重开后的版本', { timeout: 90000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'reload')
  const a = await create(user, '取景 A', true)
  const b = await create(user, '取景 B', true)
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const page = await openProject(browser, services.webBase, user, a.name)
  const item = (name: string) => page.getByTestId('canvas-item').filter({ hasText: name })
  const detail = page.getByTestId('canvas-detail')
  await edit(page, '45', '51')
  const releaseA = await closeWithDelayedRead(page, a.id)
  await item(b.name).click()
  await expect(detail).toHaveAttribute('data-canvas-id', b.id)
  await releaseA()
  await expect(detail).toHaveAttribute('data-canvas-id', b.id)
  await expect(item(b.name)).toHaveAttribute('data-selected', 'true')

  await edit(page, '45', '62')
  const releaseB = await closeWithDelayedRead(page, b.id)
  await item(a.name).click()
  await expect(detail).toHaveAttribute('data-canvas-id', a.id)
  await expect(detail).toHaveAttribute('data-version', String(a.version + 1))
  await expect(item(a.name)).toHaveAttribute('data-version', String(a.version + 1))
  await item(b.name).click()
  await expect(detail).toHaveAttribute('data-canvas-id', b.id)
  await edit(page, '62', '73')
  await page.getByTestId('director-close').click()
  const latest = String(b.version + 2)
  await expect(detail).toHaveAttribute('data-version', latest)
  await releaseB()
  await expect(detail).toHaveAttribute('data-version', latest)
  await expect(item(b.name)).toHaveAttribute('data-version', latest)
  await page.getByTestId('canvas-director-right').click()
  await expect(page.getByTestId('camera-fov')).toHaveValue('73')
  assert.equal(await item(a.name).getAttribute('data-selected'), 'false')
})
