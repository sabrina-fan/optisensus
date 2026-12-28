import { budgetEntitlementId } from './support/model-budget-web-api.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { assertNoSecretText, blockExternal } from './support/identity-web-support.mts'
import { startRemakeServices } from './support/ic-015-remake-services.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-015')
const email = 'web-ic-015-owner@example.test'

let services: Awaited<ReturnType<typeof startRemakeServices>>
let ownerCookie: string
let workspaceId: string
let projectId: string

async function shot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function syntheticVideo(seed = 1, length = 96): Buffer {
  const bytes = Buffer.alloc(length, (seed % 240) + 1)
  Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, 0x6d,
    0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d,
  ]).copy(bytes, 0)
  return bytes
}

function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function login(page: Page): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openRemake(page: Page): Promise<void> {
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  const workbench = page.getByTestId('remake-workbench')
  await expect(workbench).toBeVisible()
  await expect(workbench).toHaveAttribute('data-workspace-id', workspaceId)
  await expect(workbench).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('remake-workspace-select')).toHaveValue(workspaceId)
  await expect(page.getByTestId('remake-project-select')).toHaveValue(projectId)
  await expect(page.getByTestId('remake-permission')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('remake-empty')).toBeVisible()
  await expect(page.getByTestId('remake-reference-empty')).toBeVisible()
}

async function importVideo(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.getByTestId('remake-file-input').setInputFiles({
    name,
    mimeType: 'video/mp4',
    buffer: bytes,
  })
  const button = page.getByTestId('remake-import-button')
  await expect(button).toBeEnabled()
  await button.click()
}

type ReferenceSnapshot = {
  referenceId: string
  sourceVersionId: string
  videoSha256: string
}

async function importAndVerifyReference(page: Page, video: Buffer): Promise<ReferenceSnapshot> {
  const videoSha256 = sha256Of(video)
  await importVideo(page, '本地合成参考片.mp4', video)
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('remake-import-status')).toContainText('已锁定源版本')

  const detail = page.getByTestId('remake-reference-detail')
  await expect(detail).toBeVisible()
  await expect(page.getByTestId('remake-reference-item')).toHaveCount(1)

  const referenceId = (await detail.getAttribute('data-reference-id')) ?? ''
  const sourceVersionId = (await detail.getAttribute('data-source-version-id')) ?? ''
  const sourceObjectVersion = (await detail.getAttribute('data-source-object-version')) ?? ''
  expect(referenceId).not.toBe('')
  expect(sourceVersionId).not.toBe('')
  expect(sourceObjectVersion).toBe(sourceVersionId)
  await expect(detail).toHaveAttribute('data-source-sha256', videoSha256)
  await expect(detail).toHaveAttribute('data-source-byte-size', '96')
  await expect(detail).toHaveAttribute('data-duration-seconds', '1')
  await expect(detail).toHaveAttribute('data-width', '1920')
  await expect(detail).toHaveAttribute('data-height', '1080')
  await expect(detail).toHaveAttribute('data-rotation', '0')
  await expect(detail).toHaveAttribute('data-end-confirmed', 'true')
  await expect(page.getByTestId('reference-file-name')).toHaveText('本地合成参考片.mp4')
  await expect(page.getByTestId('reference-content-type')).toHaveText('video/mp4')
  await expect(page.getByTestId('reference-source-version')).toHaveText(sourceVersionId)
  await expect(page.getByTestId('reference-source-object-version')).toHaveText(sourceVersionId)
  await expect(page.getByTestId('reference-source-sha256')).toHaveText(videoSha256)
  await expect(page.getByTestId('reference-byte-size')).toHaveText('96')
  await expect(page.getByTestId('reference-duration')).toHaveText('1')
  await expect(page.getByTestId('reference-display-dimensions')).toHaveText('1920×1080')
  await expect(page.getByTestId('reference-frame-rate')).toHaveText('30/1')
  await expect(page.getByTestId('reference-end-confirmed')).toHaveText('是')
  const referenceItem = page.locator(
    `[data-testid="remake-reference-item"][data-reference-id="${referenceId}"]`,
  )
  await expect(referenceItem).toHaveAttribute('data-selected', 'true')
  await expect(referenceItem).toHaveAttribute('data-source-version-id', sourceVersionId)
  await expect(referenceItem).toHaveAttribute('data-source-object-version', sourceVersionId)
  await expect(referenceItem).toHaveAttribute('data-source-sha256', videoSha256)
  await shot(page, '01-remake-reference.png')
  return { referenceId, sourceVersionId, videoSha256 }
}

type FrameSnapshot = {
  frameId: string
  executionId: string
}

async function extractPendingFrame(page: Page, referenceId: string): Promise<FrameSnapshot> {
  await page.getByTestId('remake-time-input').fill('1/3')
  await page.getByTestId('remake-request-key-input').fill('web-frame-1')
  await page.getByTestId('remake-extract-button').click()
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('remake-frame-item')).toHaveCount(1)

  const frame = page.locator('[data-testid="remake-frame-item"][data-request-key="web-frame-1"]')
  await expect(frame).toHaveAttribute('data-status', 'pending')
  await expect(frame).toHaveAttribute('data-task-status', /accepted|pending|running|queued|succeeded/u)
  await expect(frame).toHaveAttribute('data-reference-id', referenceId)
  await expect(frame.getByTestId('frame-requested-seconds')).toHaveText('1/3')
  await expect(frame.getByTestId('frame-point-seconds')).toHaveText('1/3')
  await expect(frame.getByTestId('frame-duration-seconds')).toHaveText('1')
  await expect(frame.getByTestId('frame-basis')).toHaveCount(0)
  const frameId = (await frame.getAttribute('data-frame-id')) ?? ''
  const executionId = (await frame.getAttribute('data-execution-id')) ?? ''
  expect(frameId).not.toBe('')
  expect(executionId).not.toBe('')
  await expect(frame.getByTestId('frame-refresh-button')).toBeVisible()
  await shot(page, '02-remake-frame-pending.png')
  return { frameId, executionId }
}

type ReadyFrameInput = {
  referenceId: string
  executionId: string
  sourceVersionId: string
  videoSha256: string
}

async function completeAndVerifyFrame(page: Page, input: ReadyFrameInput): Promise<string> {
  const completed = services.simulator.complete(input.executionId)
  assert.equal(completed.status, 'succeeded')
  const frame = page.locator('[data-testid="remake-frame-item"][data-request-key="web-frame-1"]')
  await frame.getByTestId('frame-refresh-button').click()
  await expect(frame).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('remake-action-status')).toContainText('已生成依据')

  const basis = frame.getByTestId('frame-basis')
  await expect(basis).toBeVisible()
  const intentKey = `remake-frame-${input.referenceId}-web-frame-1`
  const seed = createHash('sha256').update(`${input.executionId}:${intentKey}`).digest()
  const expectedOutputSha256 = sha256Of(Buffer.concat([seed, seed, seed, seed]))
  const taskId = await frame.getAttribute('data-task-id')
  assert.ok(taskId)
  const response = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/tasks/${taskId}`,
    { cookie: ownerCookie },
  )
  expect(response.status).toBe(200)
  const task = response.body.task as { output: { objectVersion: string } }
  const outputVersion = task.output.objectVersion
  expect(outputVersion).toMatch(/^av_/u)
  expect(services.assets.version(outputVersion)).toMatchObject({
    sha256: expectedOutputSha256,
    byteSize: 128,
    contentType: 'image/png',
  })
  await expect(basis).toHaveAttribute('data-source-version-id', input.sourceVersionId)
  await expect(basis).toHaveAttribute('data-source-object-version', input.sourceVersionId)
  await expect(basis).toHaveAttribute('data-source-sha256', input.videoSha256)
  await expect(basis).toHaveAttribute('data-actual-seconds', '1/3')
  await expect(basis).toHaveAttribute('data-actual-pts', '30000')
  await expect(basis).toHaveAttribute('data-actual-time-base-numerator', '1')
  await expect(basis).toHaveAttribute('data-actual-time-base-denominator', '90000')
  await expect(basis).toHaveAttribute('data-output-sha256', expectedOutputSha256)
  await expect(basis).toHaveAttribute('data-output-object-version', outputVersion)
  await expect(basis).toHaveAttribute('data-output-width', '1920')
  await expect(basis).toHaveAttribute('data-output-height', '1080')
  await expect(basis).toHaveAttribute('data-output-byte-size', '128')
  await expect(basis).toHaveAttribute('data-output-content-type', 'image/png')
  await expect(frame.getByTestId('frame-actual-seconds')).toHaveText('1/3')
  await expect(frame.getByTestId('frame-actual-pts')).toContainText('30000 × 1/90000')
  await expect(frame.getByTestId('frame-source-version-id')).toHaveText(input.sourceVersionId)
  await expect(frame.getByTestId('frame-source-object-version')).toHaveText(input.sourceVersionId)
  await expect(frame.getByTestId('frame-output-dimensions')).toHaveText('1920×1080')
  await expect(frame.getByTestId('frame-output-object-version')).toHaveText(outputVersion)
  await expect(frame.getByTestId('frame-output-sha256')).toHaveText(expectedOutputSha256)
  await expect(frame.getByTestId('frame-output-bytes')).toHaveText('128')
  await shot(page, '03-remake-frame-ready.png')
  return expectedOutputSha256
}

type FrameIdentity = {
  referenceId: string
  frameId: string
}

async function rejectUncertainSource(page: Page, input: FrameIdentity): Promise<void> {
  services.simulator.setProbeOverride({ endConfirmed: false, endReason: 'eof_not_reached' })
  const uncertainVideo = syntheticVideo(2, 96)
  await importVideo(page, '结束位置不确定.mp4', uncertainVideo)
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'error', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute(
    'data-code',
    'REMAKE_SOURCE_INDETERMINATE',
  )
  await expect(page.getByTestId('remake-import-status')).toContainText('结束位置未确认')
  await expect(page.getByTestId('remake-reference-item')).toHaveCount(1)
  await expect(page.getByTestId('remake-reference-detail')).toHaveAttribute(
    'data-reference-id',
    input.referenceId,
  )
  await expect(page.getByTestId('remake-frame-item')).toHaveCount(1)
  await expect(
    page.locator(`[data-testid="remake-frame-item"][data-frame-id="${input.frameId}"]`),
  ).toHaveAttribute('data-status', 'ready')
  await shot(page, '04-remake-source-rejected.png')
  services.simulator.setProbeOverride(undefined)
}

type ReloadedFrameInput = FrameIdentity & {
  expectedOutputSha256: string
}

async function verifyReloadedFrames(page: Page, input: ReloadedFrameInput): Promise<void> {
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('remake-workbench')).toBeVisible()
  await expect(page.getByTestId('remake-reference-item')).toHaveCount(1)
  await expect(page.getByTestId('remake-reference-detail')).toHaveAttribute(
    'data-reference-id',
    input.referenceId,
  )
  await expect(page.getByTestId('remake-frame-item')).toHaveCount(1)
  await expect(
    page.locator(`[data-testid="remake-frame-item"][data-frame-id="${input.frameId}"]`),
  ).toHaveAttribute('data-status', 'ready')
  await expect(page.getByTestId('frame-basis')).toBeVisible()
  await expect(page.getByTestId('frame-output-sha256')).toHaveText(input.expectedOutputSha256)
}

type TimeRejection = {
  time: string
  code: string
  message: string
  screenshot?: string
}

async function expectTimeRejected(page: Page, input: TimeRejection): Promise<void> {
  await page.getByTestId('remake-time-input').fill(input.time)
  await page.getByTestId('remake-extract-button').click()
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-state', 'error')
  await expect(page.getByTestId('remake-action-status')).toHaveAttribute('data-code', input.code)
  await expect(page.getByTestId('remake-action-status')).toContainText(input.message)
  await expect(page.getByTestId('remake-frame-item')).toHaveCount(1)
  if (input.screenshot) await shot(page, input.screenshot)
}

async function assertBrowserStayedLocal(page: Page, blocked: string[]): Promise<void> {
  const html = await page.content()
  await assertNoSecretText(html)
  expect(html).not.toContain('/v1/cos/grants/')
  expect(html).not.toContain('readGrant')
  expect(html).not.toContain('uploadGrant')
  expect(blocked).toEqual([])
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  await mkdir(screenshotDir, { recursive: true })
  services = await startRemakeServices()
  const account = await createSessionAccount(services.apiBase, email, '合成 IC-015 视频复刻用户')
  ownerCookie = account.cookie
  workspaceId = await createWorkspace(services.apiBase, email, 'IC-015 复刻空间')
  await grantEntitlement(services.apiBase, account.cookie, workspaceId, 'ic')
  const base = `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/usage`
  const entitlementId = await budgetEntitlementId(services.apiBase, account.cookie, workspaceId, 'ic')
  const model = 'frame-model-v1'
  const terms = [
    { unit: 'provider_fee_micros', estimateAmount: 300 },
    { unit: 'compute_ms', estimateAmount: 1000 },
  ]
  for (const { unit } of terms) {
    const budget = await permissionApiRequest(services.apiBase, `${base}/budgets`, {
      method: 'PUT',
      cookie: account.cookie,
      body: { entitlementId, userId: account.userId, model, unit, limitAmount: 1_000_000 },
    })
    expect(budget.status).toBe(200)
  }
  const rule = await permissionApiRequest(services.apiBase, `${base}/pricing-rules`, {
    method: 'POST',
    cookie: account.cookie,
    body: {
      entitlementId,
      taskKind: 'remake_frame',
      operation: 'media.frame',
      model,
      terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
    },
  })
  expect(rule.status).toBe(201)
  const project = await createProject(services.apiBase, account.cookie, workspaceId, 'ic', '参考片取帧项目')
  projectId = project.id
})

test.afterAll(async () => {
  await services?.close()
})

test('仅开通无限画布时导入参考片、按时间点取帧并拒绝异常源与非法时间', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.proxyUrl, services.assets.url])
  await login(page)
  await openRemake(page)

  const video = syntheticVideo(1, 96)
  const reference = await importAndVerifyReference(page, video)
  const frame = await extractPendingFrame(page, reference.referenceId)
  const expectedOutputSha256 = await completeAndVerifyFrame(page, {
    referenceId: reference.referenceId,
    executionId: frame.executionId,
    sourceVersionId: reference.sourceVersionId,
    videoSha256: reference.videoSha256,
  })
  await rejectUncertainSource(page, { referenceId: reference.referenceId, frameId: frame.frameId })
  await verifyReloadedFrames(page, {
    referenceId: reference.referenceId,
    frameId: frame.frameId,
    expectedOutputSha256,
  })
  await expectTimeRejected(page, {
    time: '2',
    code: 'REMAKE_TIME_OUT_OF_RANGE',
    message: '超出参考片可判定范围',
    screenshot: '05-remake-time-rejected.png',
  })
  await expectTimeRejected(page, {
    time: '1/0',
    code: 'REMAKE_TIME_INVALID',
    message: '格式无效',
  })
  await assertBrowserStayedLocal(page, blocked)
})
