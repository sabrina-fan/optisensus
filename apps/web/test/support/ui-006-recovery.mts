import { channel } from 'node:diagnostics_channel'
import { EventEmitter, once } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { expect, type Locator, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  getGenerationViaApi,
  openGenerationTask,
  WEB_GEN_ASYNC_PROFILE,
} from './jm-010-generation-web-flow.mts'
import {
  prepareAsyncRecoveryTask,
  readBudget,
  refreshGenerationViaApi,
  submitOperationCount,
} from './jm-011-remake-web-flow.mts'

type Scenario = Awaited<ReturnType<typeof prepareAsyncRecoveryTask>>
type Lookup = { request: IncomingMessage; response: ServerResponse }

// 只拦截本套件本次新提交的异步原单。模拟器在同一请求的同步入口消费 failNext，
// 避免让授权列表、其他任务或后台下一轮扫描提前耗掉一次性失败。
export function holdReceipt({ simulator, namespace }: NarrationWebServices) {
  const port = Number(new URL(simulator.url).port)
  const offset = simulator.operations.length
  const requests = channel('http.server.request.start')
  const events = new EventEmitter()
  let held = true
  function observe(message: unknown) {
    const { request, response } = message as Lookup
    if (request.socket.localPort !== port || request.method !== 'GET') return
    const original = simulator.operations.slice(offset).find((op) => op.kind === 'submit')
    if (!original || request.url !== '/v1/models/invocations/' + original.invocationId) return
    if (simulator.invocation(namespace, original.invocationId)?.profileKey !== WEB_GEN_ASYNC_PROFILE) return
    if (held) simulator.failNext(403, 'MODEL_AUTHORIZATION_REVOKED')
    response.once('finish', () => events.emit('receipt', response.statusCode))
  }
  requests.subscribe(observe)
  return {
    release: () => {
      held = false
    },
    next: async (status: number) => {
      const receipt: unknown = await once(events, 'receipt', { signal: AbortSignal.timeout(15000) })
      expect(receipt).toEqual([status])
    },
    close: () => requests.unsubscribe(observe),
  }
}

async function prepare(services: NarrationWebServices, automatic: boolean) {
  const scenario = await prepareAsyncRecoveryTask(services, WEB_GEN_ASYNC_PROFILE, {
    name: automatic ? '自动核对的第二天' : '待核对的第二天',
    idempotencyKey: automatic ? 'ui006-auto-recover' : 'ui006-recover',
  })
  const { taskId, pending } = scenario
  expect(pending.status).toBe('pending')
  expect(pending.invocationId).toBeTruthy()
  expect(pending.providerRequestId).toBeTruthy()
  const { attempt } = await refreshGenerationViaApi(services, taskId, { attemptId: pending.attemptId })
  expect(attempt.status).toBe('uncertain')
  expect(attempt.errorCode).toBe('MODEL_AUTHORIZATION_REVOKED')
  expect(await readBudget(services, taskId)).toMatchObject({
    actual_spent_total: 0,
    reserved_total: 500,
    reconciliation: { balanced: true },
    requests: [{ status: 'review_required', reserved_amount: 500 }],
  })
  return scenario
}

async function verifySettlement(services: NarrationWebServices, { taskId, pending }: Scenario) {
  const generation = await getGenerationViaApi(services, taskId)
  expect(generation.attempts).toHaveLength(1)
  expect(generation.attempts[0]).toMatchObject({
    attemptId: pending.attemptId,
    invocationId: pending.invocationId,
    providerRequestId: pending.providerRequestId,
    versionNumber: 1,
    status: 'succeeded',
  })
  const operations = services.simulator.operations.filter((op) => op.invocationId === pending.invocationId)
  expect(operations.map((op) => op.kind)).toEqual(['submit', 'lookup'])
  const budget = await readBudget(services, taskId)
  expect(budget.requests).toHaveLength(1)
  expect(budget).toMatchObject({
    actual_spent_total: 80,
    reserved_total: 0,
    reconciliation: { balanced: true },
    requests: [{ segment_index: 1, status: 'settled', settled_amount: 80 }],
  })
}

async function verifyPendingAccess(page: Page, services: NarrationWebServices) {
  const refresh = page.getByTestId('narration-models-refresh')
  const price = page.getByTestId('jm-price-1')
  const submit = page.getByTestId('narration-generation-submit-1')
  services.simulator.setAuthorization(services.namespace, WEB_GEN_ASYNC_PROFILE, 'revoked', null)
  try {
    await refresh.click()
    await expect(price).toContainText('已撤销')
    await expect(price).not.toContainText(/微元|\d+(?:\.\d+)? 元/u)
    await expect(submit).toBeDisabled()
    await price.screenshot({ path: services.screenshotDir + '/recovery-revoked.png' })
  } finally {
    services.simulator.setAuthorization(services.namespace, WEB_GEN_ASYNC_PROFILE, 'active', null)
  }
  await refresh.click()
  await expect(price.getByText('渠道报价 · 预计 0.000500 元', { exact: true })).toHaveCount(1)
  await expect(price.getByText('供应商实扣 未知', { exact: true })).toHaveCount(1)
  await expect(submit).toBeDisabled()
}

async function manualRecovery(
  page: Page,
  services: NarrationWebServices,
  { taskId, pending }: Scenario,
  gate: ReturnType<typeof holdReceipt>,
  path: string,
) {
  await page.reload()
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-uncertain-1')).toBeVisible()
  // 先见到一次真实后台扫描被拒，再仅在浏览器发起手查时放行。
  await gate.next(403)
  const [result] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(path) && r.request().method() === 'POST'),
    page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(path)).then(gate.release),
    page.getByTestId('narration-generation-refresh-1').click(),
  ])
  const receipt = (await result.json()) as { attempt: Scenario['pending'] }
  expect(receipt.attempt.attemptId).toBe(pending.attemptId)
  expect(receipt.attempt.status).toBe('succeeded')
}

async function automaticRecovery(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  gate: ReturnType<typeof holdReceipt>,
) {
  gate.release()
  await gate.next(200)
  // 模拟中台响应先于业务事务提交，等账本落地后再从页面重开。
  await expect.poll(async () => (await readBudget(services, taskId)).actual_spent_total).toBe(80)
  await page.reload()
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-uncertain-1')).toHaveCount(0)
}

async function verifyPendingPrice(
  page: Page,
  services: NarrationWebServices,
  price: Locator,
  screenshot: string,
  order: 'manual' | 'automatic',
) {
  await expect(price.getByText('渠道报价 · 预计 0.000500 元', { exact: true })).toHaveCount(1)
  await expect(price).toHaveText(/^费用待对账，暂停提交 · 任务可用 0\.004500 元渠道报价/u)
  await expect(price.getByText('供应商实扣 未知', { exact: true })).toHaveCount(1)
  await price.screenshot({ path: screenshot + '-pending-price.png' })
  await expect(page.getByTestId('narration-budget-reserved-total')).toHaveText('已预留 0.000500 元')
  await expect(price.getByText('预留 0.000500 元', { exact: true })).toHaveCount(1)
  await expect(price.getByText('账本净额 0.000000 元', { exact: true })).toHaveCount(1)
  await expect(page.getByTestId('narration-budget-actual-total')).toHaveText('账本净额 0.000000 元')
  if (order === 'manual') {
    const original = page.viewportSize()!
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(price).toBeVisible()
    expect(await price.evaluate((node) => node.getBoundingClientRect().right <= innerWidth)).toBe(true)
    await price.screenshot({ path: screenshot + '-narrow.png' })
    await page.setViewportSize(original)
    await verifyPendingAccess(page, services)
  }
}

export async function verifyRecovery(
  page: Page,
  services: NarrationWebServices,
  open: (page: Page) => Promise<string[]>,
  order: 'manual' | 'automatic',
) {
  const gate = holdReceipt(services)
  const initial = submitOperationCount(services)
  try {
    const scenario = await prepare(services, order === 'automatic')
    const { taskId } = scenario
    const before = submitOperationCount(services)
    expect(before).toBe(initial + 1)
    const blocked = await open(page)
    const path = '/tasks/' + taskId + '/generation/refresh'
    let manualRequests = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith(path)) manualRequests++
    })
    await openGenerationTask(page, services, taskId)
    await expect(page.getByTestId('narration-generation-submit-1')).toBeDisabled()
    await expect(page.getByTestId('narration-generation-uncertain-1')).toBeVisible()
    const segment = page.getByTestId('narration-generation-segment-1')
    const screenshot = services.screenshotDir + '/recovery-' + order
    await segment.screenshot({ path: screenshot + '-uncertain.png' })
    const price = segment.getByTestId('jm-price-1')
    await verifyPendingPrice(page, services, price, screenshot, order)
    if (order === 'manual') await manualRecovery(page, services, scenario, gate, path)
    else await automaticRecovery(page, services, taskId, gate)
    await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
    await expect(page.getByTestId('jm-reference-locked')).toBeVisible()
    await expect(page.getByTestId('narration-apply-library')).toBeDisabled()
    expect(manualRequests).toBe(order === 'manual' ? 1 : 0)
    expect(submitOperationCount(services)).toBe(before)
    await verifySettlement(services, scenario)
    await expect(price.getByText('供应商实扣 0.000080 元', { exact: true })).toHaveCount(1)
    await expect(price.getByText('预留 0.000000 元', { exact: true })).toHaveCount(1)
    await expect(price.getByText('账本净额 0.000080 元', { exact: true })).toHaveCount(1)
    await expect(price).not.toContainText(/供应商实扣\s*未知/u)
    await price.screenshot({ path: screenshot + '-settled-price.png' })
    await segment.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await segment.screenshot({ path: screenshot + '.png', animations: 'disabled' })
    expect(blocked).toEqual([])
  } finally {
    gate.close()
  }
}
