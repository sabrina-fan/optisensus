import { expect, test, type Page } from '@playwright/test'
import {
  configureNarrationSpeechBudget,
  seedSpeechAnalysisProfile,
} from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  expectNotice,
  loginNarration,
  recordNarrationTraffic,
  waitNarrationPage,
  type NarrationTraffic,
} from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const SCRIPT_LONG = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉'
  .split('')
  .map((char) => `${char}号口播测试内容文稿。`)
  .join('')

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.scratch/delivery/evidence/JM-005',
    label: 'JM-005',
    batch: 'jm005web',
    email: 'web-jm-005-owner@example.test',
    viewerEmail: 'web-jm-005-viewer@example.test',
  })
  seedSpeechAnalysisProfile(services.simulator, services.namespace, 'analysis-default')
  await configureNarrationSpeechBudget(services, 'speech.analyze')
})

test.afterAll(async () => {
  await services?.close()
})

async function openNarration(page: Page, services: NarrationWebServices, canWrite: boolean): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
}

async function fillTaskBasics(
  page: Page,
  input: { name: string; script: string; scene: string; speed: string; budget: string },
): Promise<void> {
  await page.getByTestId('narration-task-name').fill(input.name)
  await page.getByTestId('narration-task-script').fill(input.script)
  await page.getByTestId('narration-task-scene').fill(input.scene)
  await page.getByTestId('narration-task-speed').fill(input.speed)
  await page.getByTestId('narration-task-budget').fill(input.budget)
}

async function assertNoPaceLeak(traffic: NarrationTraffic, page: Page): Promise<void> {
  await traffic.flush()
  const jmBodies = traffic.responses
    .filter((response) => new URL(response.url).pathname.includes('/jm/tasks'))
    .map((response) => response.body)
    .join('\n')
  const visible = await page.locator('body').innerText()
  for (const forbidden of ['readGrant', 'objectVersion', 'expiresAt']) {
    expect(jmBodies, 'JM 任务响应不得泄露媒体读取授权细节').not.toContain(forbidden)
    expect(visible, '页面不得泄露媒体读取授权细节').not.toContain(forbidden)
  }
}

async function openOwnerSession(page: Page): Promise<{ blocked: string[]; traffic: NarrationTraffic }> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarration(page, services, true)
  return { blocked, traffic }
}

async function createBalancedTask(page: Page): Promise<{ taskId: string; secondText: string }> {
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-duration-source')).toHaveValue('auto')
  await expect(page.getByTestId('narration-expected-seconds')).toHaveValue('')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('尚未保存分段规划')
  await fillTaskBasics(page, {
    name: '合成语速均衡任务',
    script: SCRIPT_LONG,
    scene: '合成口播场景',
    speed: '5',
    budget: '100',
  })
  await page.getByTestId('narration-duration-source').selectOption('text')
  await page.getByTestId('narration-expected-seconds').fill('42')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  const taskId = await page.getByTestId('narration-task-item').first().getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await expect(page.getByTestId('narration-timing-summary')).toContainText('2 段')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 42 秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('语速 4.76 字/秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('按指定总时长，完整句子优先')
  await expect(page.getByTestId('narration-segment-row-0')).toBeVisible()
  await expect(page.getByTestId('narration-segment-row-1')).toBeVisible()
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('29')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('13')
  const firstText = await page.getByTestId('narration-segment-text-0').inputValue()
  const secondText = await page.getByTestId('narration-segment-text-1').inputValue()
  expect(`${firstText}${secondText}`).toBe(SCRIPT_LONG)
  await services.screenshot(page, '01-balanced-segments-v1.png')
  return { taskId: taskId ?? '', secondText }
}

async function applyLibraryAndCalibrate(page: Page): Promise<void> {
  await page.getByTestId('narration-library-select').selectOption(services.authorizedLibraryId)
  await clickAndAwait(page, page.getByTestId('narration-apply-library'), 'POST', '/apply-library', 200)
  await expectNotice(page, 'ok', '已套用人物与音色（v2）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await services.screenshot(page, '02-library-applied-v2.png')
  await clickAndAwait(page, page.getByTestId('narration-calibrate-pace'), 'POST', '/calibrate', 200)
  await expectNotice(page, 'ok', '参考语速已校准并应用（v3）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('4.55')
  await expect(page.getByTestId('narration-pace-badge')).toHaveText('已校准')
  await expect(page.getByTestId('narration-pace-profile')).toContainText('参考语速 4.55 字/秒')
  await expect(page.getByTestId('narration-pace-profile')).toContainText('有效口播 15 字')
  await expect(page.getByTestId('narration-pace-evidence')).toContainText('有效口播 15 字')
  await expect(page.getByTestId('narration-pace-evidence')).toContainText('人声区间 2 段')
  await expect(page.getByTestId('narration-pace-evidence')).toContainText('静音区间 1 段')
  await expect(page.getByTestId('narration-pace-timeline')).toBeVisible()
  await expect(page.getByTestId('narration-timing-summary')).toContainText('2 段')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 42 秒')
  await services.screenshot(page, '03-pace-calibrated-v3.png')
}

async function saveManualAndRecalculate(page: Page, taskId: string, secondText: string): Promise<void> {
  await page.getByTestId('narration-segment-duration-1').fill('12')
  await clickAndAwait(page, page.getByTestId('narration-segments-save'), 'PUT', '/segments', 200)
  await expectNotice(page, 'ok', '分段已保存（v4）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expect(page.getByTestId('narration-segment-manual-0')).toHaveCount(0)
  await expect(page.getByTestId('narration-segment-manual-1')).toHaveText('手动分段')
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('29')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('12')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 41 秒')
  await expect(page.getByTestId('narration-segment-text-1')).toHaveValue(secondText)
  await services.screenshot(page, '04-manual-segment-saved-v4.png')
  await page.getByTestId('narration-task-speed').fill('6')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', `/jm/tasks/${taskId}`, 200)
  await expectNotice(page, 'ok', '草稿已保存（v5）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('23')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('12')
  await expect(page.getByTestId('narration-segment-text-1')).toHaveValue(secondText)
  await expect(page.getByTestId('narration-segment-manual-1')).toHaveText('手动分段')
  await expect(page.getByTestId('narration-segment-manual-0')).toHaveCount(0)
  await expect(page.getByTestId('narration-timing-summary')).toContainText('2 段')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 35 秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('语速 5.71 字/秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('已保留手动分段')
  await services.screenshot(page, '05-manual-preserved-after-recalc-v5.png')
}

async function reopenManualTask(page: Page, taskId: string, secondText: string): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await waitNarrationPage(page, services, true)
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  await expect(item).toHaveAttribute('data-version', '5')
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expectNotice(page, 'ok', '已打开口播任务（v5）')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('6')
  await expect(page.getByTestId('narration-duration-source')).toHaveValue('text')
  await expect(page.getByTestId('narration-expected-seconds')).toHaveValue('42')
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('23')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('12')
  await expect(page.getByTestId('narration-segment-text-1')).toHaveValue(secondText)
  await expect(page.getByTestId('narration-segment-manual-1')).toHaveText('手动分段')
  await expect(page.getByTestId('narration-pace-profile')).toContainText('参考语速 4.55 字/秒')
  await expect(page.getByTestId('narration-pace-timeline')).toBeVisible()
  await services.screenshot(page, '06-reopened-manual-v5.png')
}

test('按目标时长均衡分段、校准参考语速，手改单段回读并在重算后保留', async ({ page }) => {
  const { blocked, traffic } = await openOwnerSession(page)
  const { taskId, secondText } = await createBalancedTask(page)
  await applyLibraryAndCalibrate(page)
  await saveManualAndRecalculate(page, taskId, secondText)
  await reopenManualTask(page, taskId, secondText)
  await assertNoPaceLeak(traffic, page)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

async function createAndPlanAutoTask(page: Page): Promise<void> {
  await page.getByTestId('narration-task-new').click()
  await fillTaskBasics(page, {
    name: '合成人声检测任务',
    script: SCRIPT_LONG,
    scene: '合成口播场景',
    speed: '6.3',
    budget: '150',
  })
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('尚未保存分段规划')
  await clickAndAwait(page, page.getByTestId('narration-plan'), 'POST', '/plan', 200)
  await expectNotice(page, 'ok', '已按目标时长完成均衡分段（v2）')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 34 秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('语速 5.88 字/秒')
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('29')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('5')
  await services.screenshot(page, '07-planned-auto-v2.png')
}

async function assertNoVoicePreserved(page: Page): Promise<void> {
  services.simulator.setAnalysisOutcome('review')
  await clickAndAwait(page, page.getByTestId('narration-calibrate-pace'), 'POST', '/calibrate', 422)
  await expectNotice(page, 'error', '未检测到有效人声，请上传包含清晰口播的音色样本后再测量语速')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('6.3')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 34 秒')
  await expect(page.getByTestId('narration-pace-profile')).toHaveCount(0)
  await expect(page.getByTestId('narration-pace-badge')).toHaveCount(0)
  await expect(page.getByTestId('narration-pace-evidence')).toHaveCount(0)
  await services.screenshot(page, '08-no-valid-voice.png')
}

async function assertRecoveredCalibration(page: Page): Promise<void> {
  services.simulator.setAnalysisOutcome(undefined)
  await clickAndAwait(page, page.getByTestId('narration-calibrate-pace'), 'POST', '/calibrate', 200)
  await expectNotice(page, 'ok', '参考语速已校准并应用（v4）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('4.55')
  await expect(page.getByTestId('narration-pace-profile')).toContainText('参考语速 4.55 字/秒')
  await expect(page.getByTestId('narration-timing-summary')).toContainText('总时长 44 秒')
  await expect(page.getByTestId('narration-segment-duration-0')).toHaveValue('29')
  await expect(page.getByTestId('narration-segment-duration-1')).toHaveValue('15')
  await expect(page.getByTestId('narration-pace-timeline')).toBeVisible()
  await services.screenshot(page, '09-calibrated-recovered-v4.png')
}

test('语音分析无有效人声时明确提示并保留任务，恢复后可重新校准', async ({ page }) => {
  const { blocked, traffic } = await openOwnerSession(page)
  await createAndPlanAutoTask(page)
  await page.getByTestId('narration-library-select').selectOption(services.authorizedLibraryId)
  await clickAndAwait(page, page.getByTestId('narration-apply-library'), 'POST', '/apply-library', 200)
  await expectNotice(page, 'ok', '已套用人物与音色（v3）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await assertNoVoicePreserved(page)
  await assertRecoveredCalibration(page)
  await assertNoPaceLeak(traffic, page)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('只读角色可查看分段与校准证据，所有编辑和校准入口禁用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await openNarration(page, services, false)
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByRole('heading', { name: '选择任务查看作品' })).toBeVisible()
  const editingControls = [
    'narration-task-save',
    'narration-task-generate',
    'narration-apply-library',
    'narration-plan',
    'narration-calibrate-pace',
    'narration-segments-save',
    'narration-duration-source',
    'narration-expected-seconds',
  ]
  for (const testId of editingControls) await expect(page.getByTestId(testId)).toHaveCount(0)
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  for (const testId of editingControls) await expect(page.getByTestId(testId)).toBeDisabled()
  await expect(page.getByTestId('narration-task-name')).toBeDisabled()
  await expect(page.getByTestId('narration-segment-text-0')).toBeDisabled()
  await expect(page.getByTestId('narration-segment-duration-0')).toBeDisabled()
  await expect(page.getByTestId('narration-pace-timeline')).toBeVisible()
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await services.screenshot(page, '10-viewer-readonly.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
