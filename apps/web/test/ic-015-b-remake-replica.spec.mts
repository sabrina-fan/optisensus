import { returnToOverviewAfterLogin, submitLoginForm } from './support/permissions-web-browser.mts'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Download, type Page } from '@playwright/test'
import { speechAnalysisEvidence } from '../../api/test/support/mp-006-analysis-fixtures.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { resolveTools } from '../../api/src/render/engine-support.ts'
import {
  generateReplacementPng,
  generateSyntheticMultiShotMp4,
} from '../../api/test/support/remake-plan-media-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { root } from './support/identity-fixtures.mts'
import { assertNoSecretText, blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
import {
  downloadCurrentGrant,
  expectExpiredGrantRejected,
  expectRevokedGrantRejected,
} from './support/ic-015-b-download-web.mts'
import { startRemakeServices } from './support/ic-015-remake-services.mts'

const screenshotDir = resolve(root, process.env.IC015_SCREENSHOT_DIR ?? '.scratch/delivery/evidence/ic-015-b')
const speechProfileKey = 'speech-analysis-review'
const ownerEmail = 'web-ic-015-b-owner@example.test'
const viewerEmail = 'web-ic-015-b-viewer@example.test'
let services: Awaited<ReturnType<typeof startRemakeServices>>
let multiShotBytes: Buffer
let replacementPngBytes: Buffer

// 下载授权由本机合成服务的临时自签名 TLS 桩提供。
test.use({ ignoreHTTPSErrors: true })

async function shot(page: Page, name: string, target?: ReturnType<Page['getByTestId']>): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  if (target) {
    await target.scrollIntoViewIfNeeded()
    await target.screenshot({ path: resolve(screenshotDir, name) })
    return
  }
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
  if (email === viewerEmail) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function importReference(page: Page): Promise<void> {
  await page
    .getByTestId('remake-file-input')
    .setInputFiles({ name: 'multi-shot-ref.mp4', mimeType: 'video/mp4', buffer: multiShotBytes })
  await page.getByTestId('remake-import-button').click()
  await expect(page.getByTestId('remake-import-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30_000,
  })
}

async function importAndAnalyzeShots(page: Page): Promise<void> {
  await importReference(page)
  await page.getByTestId('replica-name-input').fill('三镜复刻验收')
  await page.getByTestId('replica-speech-profile-input').selectOption(speechProfileKey)
  await page.getByTestId('replica-create-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 45_000,
  })
  await expect(page.getByTestId('replica-analysis-status')).toHaveText('analyzing')
  await page.getByTestId('replica-reconcile-analysis').click()
  await expect(page.getByTestId('replica-analysis-status')).toHaveText('flagged', { timeout: 20_000 })
  await expect(page.getByTestId('replica-voice-audit')).toHaveAttribute('data-no-valid-voice', 'true')
  await expect(page.getByTestId('replica-voice-audit')).toContainText('空（不输出虚假语速）')
  await shot(page, '01-analysis-voice-audit.png', page.getByTestId('replica-analysis-box'))
}

async function approveAndReplaceShot(page: Page): Promise<void> {
  const shots = page.getByTestId('replica-shot-item')
  await expect(shots).toHaveCount(3)
  const lockedVersionId = await shots.nth(0).getAttribute('data-source-version-id')
  expect(lockedVersionId).toBeTruthy()
  for (let i = 0; i < 3; i += 1) {
    await expect(shots.nth(i)).toHaveAttribute('data-replaced', 'false')
    await expect(page.getByTestId(`replica-shot-source-badge-${i}`)).toContainText(
      `引用原版本：${lockedVersionId}`,
    )
  }
  await shot(page, '02-storyboard-original-refs.png', page.getByTestId('remake-replica-panel'))
  for (let i = 0; i < 3; i += 1) {
    await page.getByTestId(`replica-shot-note-${i}`).fill(`镜 ${i + 1} 已核`)
    await page.getByTestId(`replica-shot-approve-${i}`).click()
    await expect(shots.nth(i)).toHaveAttribute('data-review-status', 'approved', { timeout: 15_000 })
  }
  await page
    .getByTestId('replica-shot-replace-input-1')
    .setInputFiles({ name: 'replace-shot2.png', mimeType: 'image/png', buffer: replacementPngBytes })
  await expect(shots.nth(1)).toHaveAttribute('data-replaced', 'true', { timeout: 25_000 })
  await page.getByTestId('replica-shot-camera-1').selectOption('push')
  await page.getByTestId('replica-shot-transition-1').selectOption('dissolve')
  await page.getByTestId('replica-shot-tframes-1').fill('8')
  await page.getByTestId('replica-shot-save-1').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 20_000,
  })
  await expect(shots.nth(0)).toHaveAttribute('data-review-status', 'approved')
  await expect(shots.nth(1)).toHaveAttribute('data-review-status', 'pending')
  await expect(shots.nth(2)).toHaveAttribute('data-review-status', 'approved')
  await shot(page, '03-shot-replaced-v2.png', page.getByTestId('remake-replica-panel'))
}

async function previewAndExport(page: Page): Promise<{ exportRunId: string; exportSha: string }> {
  await page.getByTestId('replica-preview-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 45_000,
  })
  const previewImg = page.getByTestId('replica-preview-image')
  await expect(previewImg).toBeVisible()
  await expect
    .poll(() => previewImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await shot(page, '04-review-and-preview.png', page.getByTestId('replica-runs-box'))
  await page.getByTestId('replica-export-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 45_000,
  })
  const exportItem = page.locator('[data-testid="replica-run-item"][data-kind="export"]').first()
  await expect(exportItem).toHaveAttribute('data-status', 'succeeded')
  const exportRunId = await exportItem.getAttribute('data-run-id')
  const exportSha = await exportItem.getAttribute('data-output-sha')
  if (!exportRunId || !exportSha) throw new Error('复刻导出运行缺少编号或摘要')
  await expect(page.getByTestId('replica-review-report')).toContainText('帧数 90/90')
  await expect(page.getByTestId('replica-review-report')).toContainText('未替换镜头 1,3')
  await expect(page.getByTestId('replica-review-report')).toContainText('已替换镜头 2')
  await page.getByTestId(`replica-run-grant-${exportRunId}`).click()
  await expect(page.getByTestId('replica-grant-info')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('replica-download-grant')).toBeEnabled()
  await shot(page, '05-export-report-and-grant.png', page.getByTestId('replica-runs-box'))
  return { exportRunId, exportSha }
}

const vadKey = 'studio-voice-detector'
function seedDetectionProfiles(ns: string) {
  const sim = services.modelSimulator
  const vad = {
    purpose: 'speech.vad',
    modelId: 'detect-voice-activity',
    provider: 'volcengine-mediakit',
    credentialAlias: 'mk-vad',
    parameters: {},
  }
  for (const entry of [
    { profileKey: vadKey },
    { profileKey: 'revoked-vad' },
    { profileKey: 'wrong-model', modelId: 'separate-voice' },
    { profileKey: 'wrong-provider', provider: 'http', credentialAlias: 'other-vad' },
    { profileKey: 'wrong-tag', capabilities: ['speech.analysis'] },
    { profileKey: 'foreign-purpose', purpose: 'speech.transcribe', capabilities: ['speech.vad'] },
  ])
    seedLProfile(sim, ns, { ...vad, ...entry })
  sim.setAuthorization(ns, 'revoked-vad', 'revoked', null)
  seedLProfile(sim, ns, {
    profileKey: 'legacy-analyze',
    purpose: 'speech.analyze',
    capabilities: ['speech.analysis'],
    modelId: 'synthetic-analysis',
  })
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-ic015b-e2e-'))
  try {
    const tools = resolveTools(undefined)
    generateSyntheticMultiShotMp4(tools.ffmpegPath, join(dir, 'multi.mp4'))
    generateReplacementPng(tools.ffmpegPath, join(dir, 'rep.png'))
    multiShotBytes = readFileSync(join(dir, 'multi.mp4'))
    replacementPngBytes = readFileSync(join(dir, 'rep.png'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  await mkdir(screenshotDir, { recursive: true })
  services = await startRemakeServices()
  const owner = await createSessionAccount(services.apiBase, ownerEmail, '合成 IC-015-B 作者')
  const workspaceId = await createWorkspace(services.apiBase, ownerEmail, 'IC-015-B 复刻空间')
  const namespace = await grantEntitlement(services.apiBase, owner.cookie, workspaceId, 'ic')
  seedDetectionProfiles(namespace)
  await configureWebModelBudget(services.apiBase, owner, {
    workspaceId,
    workbench: 'ic',
    taskKind: 'speech',
    model: 'detect-voice-activity',
    operation: 'speech.vad',
  })
  const operation = 'speech.analysis'
  const model = `vendor-speech-${speechProfileKey}`
  seedLProfile(services.modelSimulator, namespace, {
    profileKey: speechProfileKey,
    modelId: model,
    purpose: operation,
    parameters: {},
  })
  await configureWebModelBudget(services.apiBase, owner, {
    workspaceId,
    workbench: 'ic',
    taskKind: 'speech',
    model,
    operation,
  })
  await createProject(services.apiBase, owner.cookie, workspaceId, 'ic', '视频复刻分镜项目')
  const viewer = await createSessionAccount(services.apiBase, viewerEmail, '合成 IC-015-B 只读')
  await acceptInvitation(
    services.apiBase,
    viewer.cookie,
    await inviteMember(services.apiBase, owner.cookie, workspaceId, viewerEmail, 'viewer'),
  )
  services.modelSimulator.setAnalysisOutcome('review')
})

test.afterAll(async () => {
  await services?.close()
})

test('离线浏览器端到端：分镜与人声审计、单镜替换、复核失效、预览与复刻导出', async ({ page }) => {
  const blocked: string[] = []
  const downloads: Download[] = []
  page.on('download', (file) => downloads.push(file))
  await blockExternal(page, services.webBase, blocked, [
    services.proxyUrl,
    services.assets.url,
    services.tlsUrl,
  ])
  await loginAs(page, ownerEmail)
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('remake-workbench')).toHaveAttribute('data-can-write', 'true')
  await importAndAnalyzeShots(page)
  await approveAndReplaceShot(page)
  const { exportRunId, exportSha } = await previewAndExport(page)
  await page.waitForTimeout(150)
  expect(downloads).toEqual([])
  await downloadCurrentGrant(page, downloads, exportRunId, exportSha)
  await expectExpiredGrantRejected(page, downloads, exportRunId)
  await expectRevokedGrantRejected(page, downloads, exportRunId, services.assets)
  expect(downloads).toHaveLength(1)
  const html = await page.content()
  await assertNoSecretText(html)
  expect(html).not.toContain('/v1/cos/')
  expect(html).not.toContain('/Users/')
  expect(blocked).toEqual([])
})

test('只读成员访问时复刻写入控件全部禁用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [
    services.proxyUrl,
    services.assets.url,
    services.tlsUrl,
  ])
  await loginAs(page, viewerEmail)
  await page.goto(`${services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('remake-workbench')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('replica-create-button')).toBeDisabled()
  await expect(page.getByTestId('replica-speech-profile-input')).toBeDisabled()
  await expect(page.getByTestId('replica-preview-button')).toBeDisabled()
  await expect(page.getByTestId('replica-export-button')).toBeDisabled()
  await expect(page.getByTestId('replica-shot-replace-input-0')).toBeDisabled()
  await expect(page.getByTestId('replica-shot-approve-0')).toBeDisabled()
  await shot(page, '06-viewer-readonly.png', page.getByTestId('remake-replica-panel'))
  expect(blocked).toEqual([])
})

async function openVoiceForm(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [
    services.proxyUrl,
    services.assets.url,
    services.tlsUrl,
  ])
  await loginAs(page, ownerEmail)
  await page.goto(services.webBase + '/ic-015/remake', { waitUntil: 'networkidle' })
  if (!(await page.getByTestId('replica-name-input').count())) await importReference(page)
  return blocked
}

test('IC-015 独立人声检测可选，未选择时不派语音单', async ({ page }) => {
  const blocked = await openVoiceForm(page)
  const selector = page.getByTestId('replica-speech-profile-input')
  await expect(selector).toHaveValue('')
  await expect(selector.locator('option')).toHaveCount(4)
  const keys = await selector
    .locator('option')
    .evaluateAll((options) => options.map((o) => o.getAttribute('value')))
  expect(new Set(keys)).toEqual(new Set(['', speechProfileKey, 'legacy-analyze', vadKey]))
  const start = services.modelSimulator.requests.length
  await page.getByTestId('replica-name-input').fill('仅分析画面')
  await page.getByTestId('replica-create-button').click()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30000,
  })
  expect(
    services.modelSimulator.requests.slice(start).some((r) => r.path.startsWith('/v1/speech/')),
  ).toBeFalsy()
  expect(blocked).toEqual([])
})

test('IC-015 人声检测选定后切换账号或撤权，阻止创建计划', async ({ page }) => {
  const blocked = await openVoiceForm(page)
  const selected = page.getByTestId('replica-speech-profile-input')
  await selected.selectOption(vadKey)
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/remake-plans')) posts.push(r.url())
  })
  const send = async () => {
    await page.getByTestId('replica-create-button').click()
    await expect(page.getByTestId('replica-status')).toContainText('账号或语音档案已变更')
  }
  await page.route('**/api/workbench', (route) =>
    route.fulfill({ json: { status: 'ok', user: { id: 'switched-user' } } }),
  )
  await send()
  await page.unroute('**/api/workbench')
  await page.reload({ waitUntil: 'networkidle' })
  await selected.selectOption(vadKey)
  const sim = services.modelSimulator
  const ns = sim.requests.findLast((r) => r.path === '/v1/models/capabilities')?.claims?.ownerNamespace
  expect(ns).toBeTruthy()
  sim.setAuthorization(ns!, vadKey, 'revoked', null)
  try {
    await send()
  } finally {
    sim.setAuthorization(ns!, vadKey, 'active', null)
  }
  expect(posts).toEqual([])
  expect(blocked).toEqual([])
})

function setVoiceIntervals() {
  const evidence = speechAnalysisEvidence({ silence: { noiseDb: -40, minDurationMs: 1500 } })
  services.modelSimulator.setAnalysisScenario({
    submitStatus: 'succeeded',
    evidence: {
      ...evidence,
      speechRate: {
        value: null,
        spokenCharacters: 0,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 0,
        timedWordCount: 0,
      },
    },
  })
}

test('IC-015 人声检测回执失联，刷新后原用户重试只查冻结原单', async ({ page }) => {
  const blocked = await openVoiceForm(page)
  const sim = services.modelSimulator
  setVoiceIntervals()
  const start = sim.requests.length
  const requests: unknown[] = []
  await page.route('**/remake-plans', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    requests.push(route.request().postDataJSON())
    if (requests.length > 2) return route.continue()
    const accepted = await route.fetch()
    expect(accepted.status()).toBe(requests.length === 1 ? 201 : 200)
    await route.fulfill({
      status: 503,
      json: { code: 'REMAKE_PLAN_ANALYSIS_PENDING', message: '原单待核对' },
    })
  })
  const submit = async () => {
    await page.getByTestId('replica-name-input').fill('原片人声区间')
    await page.getByTestId('replica-speech-profile-input').selectOption(vadKey)
    await page.getByTestId('replica-create-button').click()
  }
  await submit()
  await expect(page.getByTestId('replica-status')).toHaveAttribute(
    'data-code',
    'REMAKE_PLAN_ANALYSIS_PENDING',
    { timeout: 30000 },
  )
  await expect(page.getByTestId('replica-status')).toContainText('查询原单')
  await submit()
  await expect(page.getByTestId('replica-status')).toContainText('查询原单')
  await page.reload({ waitUntil: 'networkidle' })
  await submit()
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success', {
    timeout: 30000,
  })
  expect(requests).toHaveLength(3)
  expect(requests[1]).toEqual(requests[0])
  expect(requests[2]).toEqual(requests[0])
  const posts = sim.requests.slice(start).filter((r) => r.path === '/v1/speech/analyses')
  expect(posts).toHaveLength(1)
  expect(posts[0]?.body).toMatchObject({ model: { purpose: 'speech.vad', profileKey: vadKey } })
  const audit = page.getByTestId('replica-voice-audit')
  await expect(page.getByTestId('replica-voice-intervals')).toContainText('2 段人声')
  await expect(page.getByTestId('replica-voice-intervals')).toContainText('无逐词时间戳')
  await expect(audit).not.toContainText('字/秒')
  await shot(page, 'vad-selection.png', page.getByTestId('replica-create-form'))
  await shot(page, 'vad-recovered.png', page.getByTestId('replica-analysis-box'))
  expect(blocked).toEqual([])
})
