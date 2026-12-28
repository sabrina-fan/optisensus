import { waitForPageQuery } from './jm-progress.mts'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { loginNarration } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import { openGenerationTask, WEB_GEN_ASYNC_PROFILE } from './jm-010-generation-web-flow.mts'
import { prepareAsyncRecoveryTask, readBudget, submitOperationCount } from './jm-011-remake-web-flow.mts'

function barrier() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function prepare(services: NarrationWebServices, key: string) {
  const before = submitOperationCount(services)
  const { taskId, pending } = await prepareAsyncRecoveryTask(services, WEB_GEN_ASYNC_PROFILE, {
    name: '进度' + key,
    idempotencyKey: 'progress-' + key,
  })
  expect(pending.status).toBe('pending')
  return { before, taskId, pending, path: '**/tasks/' + taskId + '/generation/refresh' }
}
async function attach(page: Page, services: NarrationWebServices, id: string, viewer = false) {
  waitForPageQuery(page, services, id)
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services, viewer ? services.viewerEmail : undefined)
  await openNarrationPage(page, services, !viewer)
  await openGenerationTask(page, services, id)
  await expect(state(page)).toHaveAttribute('data-status', 'pending')
  return blocked
}
const state = (p: Page) => p.getByTestId('narration-generation-state-1')
const online = (p: Page) =>
  p.evaluate(() => {
    window.dispatchEvent(new Event('online'))
  })
async function visible(page: Page, shown: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: !value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, shown)
}
async function settled(services: NarrationWebServices, id: string, before: number) {
  expect(submitOperationCount(services)).toBe(before + 1)
  const budget = await readBudget(services, id)
  expect(budget.requests).toHaveLength(1)
  expect(budget.actual_spent_total).toBe(80)
  expect(budget.reserved_total).toBe(0)
  expect(budget.reconciliation.balanced).toBe(true)
}
export async function visibility(page: Page, services: NarrationWebServices) {
  const { taskId, path, before } = await prepare(services, 'visible')
  const gate = barrier()
  const entered = barrier()
  let calls = 0
  await page.clock.install()
  await page.route(path, async (r) => {
    calls++
    entered.resolve()
    await gate.promise
    await r.fallback()
  })
  const blocked = await attach(page, services, taskId)
  await visible(page, false)
  await page.clock.fastForward(9000)
  expect(calls).toBe(0)
  await visible(page, true)
  await entered.promise
  try {
    const button = page.getByTestId('narration-generation-refresh-1')
    await expect(button).toBeDisabled()
    await online(page)
    await page.clock.fastForward(9000)
    expect(calls).toBe(1)
  } finally {
    gate.resolve()
  }
  await expect(state(page)).toHaveAttribute('data-status', 'succeeded')
  await page.clock.fastForward(12000)
  await online(page)
  await settled(services, taskId, before)
  expect(calls).toBe(1)
  expect(blocked).toEqual([])
}
export async function reconnect(page: Page, services: NarrationWebServices) {
  const { taskId, path, before } = await prepare(services, 'network')
  let calls = 0
  await page.clock.install()
  await page.route(path, async (r) => {
    if (++calls <= 2) await r.abort('failed')
    else await r.fallback()
  })
  const blocked = await attach(page, services, taskId)
  await page.clock.fastForward(3100)
  await expect(page.getByTestId('narration-generation-notice')).toContainText('保留原单')
  await page.clock.fastForward(3500)
  expect(calls).toBe(1)
  await page.clock.fastForward(3000)
  await expect.poll(() => calls).toBe(2)
  await expect(page.getByTestId('narration-generation-refresh-1')).toBeEnabled()
  await page.clock.fastForward(6600)
  expect(calls).toBe(2)
  await online(page)
  await expect(state(page)).toHaveAttribute('data-status', 'succeeded')
  expect(calls).toBe(3)
  await settled(services, taskId, before)
  expect(blocked).toEqual([])
}
export async function windows(page: Page, services: NarrationWebServices) {
  const { taskId, path, before } = await prepare(services, 'windows')
  const other = await page.context().newPage()
  const gate = barrier()
  let calls = 0
  try {
    for (const tab of [page, other])
      await tab.route(path, async (route) => {
        if (++calls === 2) gate.resolve()
        await gate.promise
        await route.fallback()
      })
    const first = await attach(page, services, taskId)
    const second = await attach(other, services, taskId)
    await Promise.all([online(page), online(other)])
    for (const tab of [page, other])
      await expect(state(tab)).toHaveAttribute('data-status', 'succeeded', { timeout: 10000 })
    expect(calls).toBe(2)
    await settled(services, taskId, before)
    expect([...first, ...second]).toEqual([])
  } finally {
    gate.resolve()
    await other.close()
  }
}
export async function revoked(page: Page, services: NarrationWebServices) {
  const { taskId, path, before } = await prepare(services, 'revoked')
  let calls = 0
  await page.clock.install()
  await page.route(path, async (route) => {
    calls++
    await route.fulfill({ status: 403, json: { code: 'ROLE_FORBIDDEN', message: '访问受限' } })
  })
  const blocked = await attach(page, services, taskId)
  await online(page)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'error')
  await page.clock.fastForward(9000)
  await online(page)
  expect(calls).toBe(1)
  expect(submitOperationCount(services)).toBe(before + 1)
  expect(blocked).toEqual([])
}

export async function lost(page: Page, services: NarrationWebServices) {
  const { taskId, path, before } = await prepare(services, 'lost')
  let calls = 0
  await page.route(path, async (route) => {
    calls++
    const committed = await route.fetch()
    expect(committed.status()).toBe(200)
    await route.abort('failed')
  })
  const blocked = await attach(page, services, taskId)
  await online(page)
  await expect(page.getByTestId('narration-generation-notice')).toContainText('保留原单')
  await page.reload()
  await openGenerationTask(page, services, taskId)
  await expect(state(page)).toHaveAttribute('data-status', 'succeeded')
  expect(calls).toBe(1)
  await settled(services, taskId, before)
  expect(blocked).toEqual([])
}

export async function viewer(page: Page, services: NarrationWebServices) {
  const { taskId, before } = await prepare(services, 'viewer')
  const reads: string[] = []
  const writes: string[] = []
  await page.clock.install()
  page.on('request', (request) => {
    const url = new URL(request.url()).pathname
    if (url.includes('/tasks/' + taskId + '/generation'))
      (request.method() === 'GET' ? reads : writes).push(url)
  })
  const blocked = await attach(page, services, taskId, true)
  const prior = reads.length
  await page.clock.fastForward(3500)
  await expect.poll(() => reads.length).toBeGreaterThan(prior)
  expect(writes).toEqual([])
  expect(submitOperationCount(services)).toBe(before + 1)
  expect(blocked).toEqual([])
}
