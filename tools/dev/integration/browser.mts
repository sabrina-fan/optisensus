import { resolve } from 'node:path'
import { chromium, type Browser, type Page, type Route } from '@playwright/test'
import { ensureDir, IntegrationError, redactSecrets, type JsonRecord } from './safety.mts'
import { simulateSyntheticProvider } from './provider.mts'
import type { RuntimeManifest } from './runtime-files.mts'
import { nestedRecord, fieldOf } from './browser-record.mts'
import {
  assertReservedUsage,
  assertSettlementOrder,
  assertSettlementResult,
  type SettlementOrder,
  assertUsageScope,
  safeUsageOf,
} from './browser-usage.mts'
import { optionalText, readResult, readSnapshot, verifySnapshot } from './browser-dom.mts'

const INITIAL_SCREENSHOT = 'base-008-integration-initial.png'
const SUCCEEDED_SCREENSHOT = 'base-008-integration-succeeded.png'
const FAILURE_SCREENSHOT = 'base-008-integration-failure.png'

export type BrowserFlowInput = {
  versions: readonly { versionId: string; sha256: string }[]
  webUrl: string
  platformBaseUrl: string
  runId: string
  manifest: RuntimeManifest
  workerPrivateKey: string
  workspaceId: string
  workbench: string
  projectId: string
  ownerNamespace: string
  actorId: string
  email: string
  password: string
  evidenceDir: string
  redactionSecrets: readonly string[]
}

type TaskHandoff = {
  sourceObjectVersion: string
  writeContentType: string
  writeMaxBytes: number
}

async function handleRoute(route: Route, webOrigin: string, blocked: Set<string>): Promise<void> {
  const raw = route.request().url()
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    await route.abort('blockedbyclient')
    return
  }
  const local = parsed.protocol === 'http:' && parsed.origin === webOrigin
  const inline = parsed.protocol === 'data:' || parsed.protocol === 'blob:'
  if (local || inline) {
    await route.continue()
    return
  }
  blocked.add(parsed.origin)
  await route.abort('blockedbyclient')
}

async function waitForResult(
  page: Page,
  expected: { status: string | null; ledger: string | null; requireExecution: boolean },
): Promise<void> {
  await page.waitForFunction(
    (want: { status: string | null; ledger: string | null; requireExecution: boolean }) => {
      const element = document.querySelector('[data-testid="integration-result"]')
      if (!element) return false
      if (element.getAttribute('data-busy') !== 'false') return false
      if (element.querySelector('[data-testid="integration-error"]')) return true
      if (element.getAttribute('data-status') === 'failed') return true
      if (want.status !== null && element.getAttribute('data-status') !== want.status) return false
      if (want.ledger !== null && element.getAttribute('data-ledger-count') !== want.ledger) return false
      if (want.requireExecution && !element.getAttribute('data-execution-id')) return false
      return true
    },
    expected,
    { timeout: 30_000 },
  )
}

async function resultFailure(page: Page, label: string, cause: unknown): Promise<IntegrationError> {
  const attrs = await readResult(page)
  const causeText = cause instanceof Error ? cause.message : ''
  const detail = attrs.error || causeText || '等待超时'
  const state = `busy=${attrs.busy}, status=${attrs.status}, ledger=${attrs.ledgerCount}`
  return new IntegrationError('BROWSER_RESULT_FAILED', `${label}（${state}）：${detail.slice(0, 300)}`)
}

async function pageJson(page: Page, path: string): Promise<{ status: number; payload: unknown }> {
  return page.evaluate(async (targetPath: string) => {
    const response = await fetch(targetPath, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const payload = await response.json().catch(() => null)
    return { status: response.status, payload }
  }, path)
}

async function loginAndOpen(page: Page, input: BrowserFlowInput): Promise<void> {
  let loginError = ''
  try {
    await page.goto(`${input.webUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await page.fill('[data-testid="login-email"]', input.email)
    await page.fill('[data-testid="login-password"]', input.password)
    await page.click('[data-testid="login-submit"]')
    await page.waitForFunction(() => location.pathname === '/workbench', null, { timeout: 30_000 })
  } catch (error) {
    loginError = await optionalText(page, '[data-testid="login-error"]')
    const detail = loginError || (error instanceof Error ? error.message : '登录超时')
    throw new IntegrationError('BROWSER_LOGIN_FAILED', `合成身份登录未完成：${detail.slice(0, 200)}`)
  }
  const params = new URLSearchParams({
    workspaceId: input.workspaceId,
    workbench: input.workbench,
    projectId: input.projectId,
  })
  await page.goto(`${input.webUrl}/workbench/integration?${params.toString()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  })
  await page.waitForSelector('[data-testid="integration-version-v1"]', { timeout: 30_000 })
  await page.waitForSelector('[data-testid="integration-version-v2"]', { timeout: 30_000 })
}

function extractHandoff(payload: unknown): TaskHandoff {
  const task = nestedRecord(payload, 'task')
  const source = nestedRecord(task, 'source')
  const write = nestedRecord(task, 'writePolicy')
  const objectVersion = fieldOf(source, 'objectVersion')
  const contentType = fieldOf(write, 'contentType')
  const maxBytes = fieldOf(write, 'maxBytes')
  if (typeof objectVersion !== 'string' || objectVersion.length === 0) {
    throw new IntegrationError('BROWSER_TASK_DETAIL_INVALID', '任务详情缺少源对象版本')
  }
  if (contentType !== 'image/png') {
    throw new IntegrationError('BROWSER_TASK_DETAIL_INVALID', '任务写策略内容类型不是 image/png')
  }
  if (typeof maxBytes !== 'number' || maxBytes < 24) {
    throw new IntegrationError('BROWSER_TASK_DETAIL_INVALID', '任务写策略最大字节不足以容纳合成样片')
  }
  return { sourceObjectVersion: objectVersion, writeContentType: contentType, writeMaxBytes: maxBytes }
}

async function createAndDispatch(page: Page, input: BrowserFlowInput) {
  await page.click('[data-testid="integration-create-task"]')
  try {
    await waitForResult(page, { status: null, ledger: null, requireExecution: true })
  } catch (error) {
    throw await resultFailure(page, '创建联调任务未完成', error)
  }
  const attrs = await readResult(page)
  if (attrs.error.length > 0) {
    throw new IntegrationError('BROWSER_CREATE_FAILED', `创建联调任务返回错误：${attrs.error}`)
  }
  if (attrs.taskId.length === 0) {
    throw new IntegrationError('BROWSER_CREATE_FAILED', '创建联调任务后缺少任务或执行标识')
  }
  const taskPath = `/api/workbench/workspaces/${encodeURIComponent(input.workspaceId)}/workbenches/${encodeURIComponent(input.workbench)}/projects/${encodeURIComponent(input.projectId)}/tasks/${encodeURIComponent(attrs.taskId)}`
  const detail = await pageJson(page, taskPath)
  if (detail.status !== 200) {
    throw new IntegrationError('BROWSER_TASK_DETAIL_INVALID', `读取任务详情失败（${detail.status}）`)
  }
  if (attrs.status === 'failed' || !attrs.executionId) {
    const code = nestedRecord(nestedRecord(detail.payload, 'task'), 'error')?.code
    const safeCode = typeof code === 'string' && /^[A-Z_]{1,64}$/u.test(code) ? code : 'UNKNOWN'
    throw new IntegrationError('BROWSER_CREATE_FAILED', `联调任务未受理（${safeCode}）`)
  }
  return {
    taskId: attrs.taskId,
    executionId: attrs.executionId,
    statusAfterDispatch: attrs.status,
    usageIdAfterDispatch: attrs.usageId,
    handoff: extractHandoff(detail.payload),
  }
}

async function fetchSafeUsage(page: Page, input: BrowserFlowInput, taskId: string): Promise<JsonRecord> {
  const usagePath = usagePathOf(input, taskId)
  const result = await pageJson(page, usagePath)
  if (result.status !== 200) {
    throw new IntegrationError('BROWSER_USAGE_FAILED', `读取用量汇总失败（${result.status}）`)
  }
  const usage = safeUsageOf(result.payload)
  if (usage.status !== 'ok') {
    throw new IntegrationError('BROWSER_USAGE_FAILED', '用量汇总响应状态异常')
  }
  assertUsageScope(usage, { ownerNamespace: input.ownerNamespace, userId: input.actorId })
  return usage
}

function usagePathOf(input: BrowserFlowInput, taskId: string) {
  return `/api/workbench/workspaces/${encodeURIComponent(input.workspaceId)}/workbenches/${encodeURIComponent(input.workbench)}/usage/summary?taskId=${encodeURIComponent(taskId)}`
}

// 重复对账前页面已是成功态，先等本次 POST 及随后的同单账本读取。
async function reconcileAndRefresh(page: Page, input: BrowserFlowInput, taskId: string, repeated: boolean) {
  const usage = new URL(usagePathOf(input, taskId), input.webUrl)
  const task = new URL(
    `../projects/${encodeURIComponent(input.projectId)}/tasks/${encodeURIComponent(taskId)}/reconcile`,
    usage,
  )
  let posted = false
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => {
        if (res.request().method() === 'POST' && res.url() === task.href) {
          posted = true
          return res.status() !== 200
        }
        return posted && res.request().method() === 'GET' && res.url() === usage.href
      },
      { timeout: 30_000 },
    ),
    page.click('[data-testid="integration-reconcile"]'),
  ])
  if (response.status() !== 200)
    throw new IntegrationError(
      repeated ? 'BROWSER_RECONCILE_REPEAT_FAILED' : 'BROWSER_RECONCILE_FAILED',
      `对账刷新 ${response.request().method()} 返回 ${response.status()}`,
    )
}

async function assertUnitTotals(page: Page) {
  const totals = page.getByTestId('budget-unit-total')
  const amounts = await totals.evaluateAll((items) =>
    items.map((item) => ({
      unit: item.getAttribute('data-unit'),
      cny: item.querySelector('[data-testid="integration-total-cny-settled"]')?.textContent,
      settled: item.querySelector('[data-testid="integration-total-settled"]')?.textContent,
    })),
  )
  if (
    amounts.length !== 2 ||
    !amounts.some(
      (item) => item.unit === 'provider_fee_micros' && item.settled === '360' && item.cny === '0.000360 元',
    ) ||
    !amounts.some((item) => item.unit === 'compute_ms' && item.settled === '1200')
  )
    throw new IntegrationError('BROWSER_USAGE_INVALID', '网页未按微元和毫秒分别显示结算')
}

async function settleTask(
  page: Page,
  input: BrowserFlowInput,
  order: SettlementOrder,
  previous?: JsonRecord,
) {
  try {
    await reconcileAndRefresh(page, input, order.taskId, previous !== undefined)
    await waitForResult(page, { status: 'succeeded', ledger: '4', requireExecution: true })
  } catch (error) {
    if (error instanceof IntegrationError) throw error
    throw await resultFailure(page, previous ? '重复对账未完成' : '对账或结算未完成', error)
  }
  const attrs = await readResult(page)
  assertSettlementResult(attrs, order)
  const usage = await fetchSafeUsage(page, input, order.taskId)
  assertSettlementOrder(usage, order, previous)
  await assertUnitTotals(page)
  return { status: attrs.status, ledgerCount: attrs.ledgerCount, usageId: attrs.usageId, usageSummary: usage }
}

async function failureScreenshot(
  page: Page,
  evidenceDir: string,
  secrets: readonly string[],
): Promise<string> {
  const path = resolve(evidenceDir, FAILURE_SCREENSHOT)
  try {
    await page.screenshot({ path, fullPage: true })
    return FAILURE_SCREENSHOT
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new IntegrationError('BROWSER_SCREENSHOT_FAILED', redactSecrets(message, secrets))
  }
}

async function runFlow(page: Page, context: { blocked: Set<string>; input: BrowserFlowInput }) {
  const { input } = context
  await loginAndOpen(page, input)
  const snapshot = await readSnapshot(page)
  verifySnapshot(snapshot, input)
  for (const [index, card] of [snapshot.versions.v1, snapshot.versions.v2].entries()) {
    const expected = input.versions[index]
    if (!expected || card.versionId !== expected.versionId || !card.text.includes(expected.sha256))
      throw new IntegrationError('BROWSER_ASSET_INVALID', '页面合成版本与中台回读不一致')
  }
  await page.screenshot({ path: resolve(input.evidenceDir, INITIAL_SCREENSHOT), fullPage: true })
  const created = await createAndDispatch(page, input)
  const preProviderUsage = await fetchSafeUsage(page, input, created.taskId)
  assertReservedUsage(preProviderUsage)
  const provider = await simulateSyntheticProvider({
    manifest: input.manifest,
    workerPrivateKey: input.workerPrivateKey,
    platformBaseUrl: input.platformBaseUrl,
    runId: input.runId,
    executionId: created.executionId,
    ownerNamespace: input.ownerNamespace,
    actorId: input.actorId,
    sourceObjectVersion: created.handoff.sourceObjectVersion,
    width: 1280,
    height: 720,
  })
  if (provider.status !== 'succeeded') {
    throw new IntegrationError('BROWSER_PROVIDER_FAILED', '模拟供应商未完成合成执行')
  }
  if (typeof provider.usageId !== 'string' || !provider.usageId)
    throw new IntegrationError('BROWSER_PROVIDER_FAILED', '模拟供应商未返回用量编号')
  const order = { taskId: created.taskId, executionId: created.executionId, usageId: provider.usageId }
  const settled = await settleTask(page, input, order)
  await page.screenshot({ path: resolve(input.evidenceDir, SUCCEEDED_SCREENSHOT), fullPage: true })
  const repeated = await settleTask(page, input, order, settled.usageSummary)
  return {
    screenshots: { initial: INITIAL_SCREENSHOT, succeeded: SUCCEEDED_SCREENSHOT },
    snapshot,
    task: {
      taskId: created.taskId,
      executionId: created.executionId,
      statusAfterDispatch: created.statusAfterDispatch,
      usageIdAfterDispatch: created.usageIdAfterDispatch,
      handoff: created.handoff,
    },
    preProviderUsage,
    provider,
    settled,
    repeated,
    blockedExternalHosts: [...context.blocked].sort(),
  }
}

export async function runBrowserFlow(input: BrowserFlowInput): Promise<JsonRecord> {
  const secrets = [input.password, ...input.redactionSecrets].filter((item) => item.length > 0)
  await ensureDir(input.evidenceDir, 0o755)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, locale: 'zh-CN' })
    const blocked = new Set<string>()
    const webOrigin = new URL(input.webUrl).origin
    await context.route('**/*', (route) => handleRoute(route, webOrigin, blocked))
    const page = await context.newPage()
    try {
      return await runFlow(page, { blocked, input })
    } catch (error) {
      const shot = await failureScreenshot(page, input.evidenceDir, secrets).catch(() => '')
      const message = redactSecrets(error instanceof Error ? error.message : String(error), secrets)
      const code = error instanceof IntegrationError ? error.code : 'BROWSER_INTEGRATION_FAILED'
      const suffix = shot.length > 0 ? `（失败截图 ${shot}）` : ''
      throw new IntegrationError(code, `${message}${suffix}`)
    } finally {
      await context.close().catch(() => undefined)
    }
  } finally {
    await browser?.close().catch(() => undefined)
  }
}
