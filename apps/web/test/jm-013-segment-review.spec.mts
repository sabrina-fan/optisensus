import { expect, test, type Page } from '@playwright/test'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { assertNoSecretLeak } from './support/jm-004-transcription-web-viewer.mts'
import {
  LINE,
  MISSING_TAIL,
  actAndWaitForPath,
  createSegmentReviewTask,
  jm013PanelScreenshot,
  jm013Screenshot,
  openSegmentReviewTask,
  openReviewedDialog,
  reviewReplacement,
  resetSegmentReviewScenario,
  setSegmentReviewScenario,
  uploadClipThroughUi,
  uploadSegmentViaApi,
  wavBytes,
} from './support/jm-013-segment-review-web-flow.mts'

let services: NarrationWebServices

type FlowContext = {
  page: Page
  taskId: string
  services: NarrationWebServices
  traffic: ReturnType<typeof recordNarrationTraffic>
  blocked: string[]
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({ partSizeBytes: 16_384 })
  await configureSegmentReviewBudgets(services)
})

test.afterAll(async () => {
  await services?.close()
})

function segmentTaskPath(taskId: string, suffix: string): string {
  return `/tasks/${taskId}/${suffix}`
}

async function assertInitialPanel({ page }: FlowContext): Promise<void> {
  const panel = page.getByTestId('segment-review-panel')
  await expect(panel).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('segment-review-readonly')).toHaveCount(0)
  const policy = page.getByTestId('segment-review-policy')
  await expect(policy).toContainText('-40 dB')
  await expect(policy).toContainText('1500 ms')
  await expect(policy).toContainText('不套用 CY 口播剪辑规则')
  await expect(policy).toContainText('OpenCC')
  await expect(policy).toContainText('不会自动付费重做')
  await expect(page.getByTestId('segment-review-models')).toContainText('speech-analysis-primary')
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('segment-blocker-0')).toContainText('还没有视频')
  await expect(page.getByTestId('segment-versions-empty-0')).toContainText('尚无导入')
}

async function uploadAndReviewMissingTail({ page, taskId, services }: FlowContext): Promise<void> {
  setSegmentReviewScenario(services, MISSING_TAIL)
  await uploadClipThroughUi(
    page,
    0,
    { name: '首段片段.mp4', mimeType: 'video/mp4', buffer: wavBytes(180, 2.4) },
    201,
  )
  await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v1')
  await expect(page.getByTestId('segment-active-version-0')).toContainText('首段片段.mp4')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'false')
  await expect(page.getByTestId('segment-review-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('segment-review-notice')).toContainText('已导入新片段（v1）')
  await expect(page.getByTestId('segment-blocker-0')).toContainText('尚未完成语音复核')

  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/0/review'), 200, async () => {
    await page.getByTestId('segment-review-button-0').click()
  })
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'review')
  await expect(page.getByTestId('segment-missed-0')).toContainText('漏词：公园散步')
  await expect(page.getByTestId('segment-reasons-0')).toContainText('漏词')
  await expect(page.getByTestId('segment-recognized-0')).toContainText(MISSING_TAIL)
  await expect(page.getByTestId('segment-silences-0')).toContainText('未检出')
  await expect(page.getByTestId('segment-voice-notice-0')).toHaveCount(0)
  await expect(page.getByTestId('segment-pitch-0')).toContainText('Hz')
  await expect(page.getByTestId('segment-review-notice')).toHaveAttribute('data-tone', 'error')
  await expect(page.getByTestId('segment-review-notice')).toContainText('需要人工试听复核')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('segment-review-blocked')).toContainText('漏词')
  await expect(page.getByTestId('segment-confirm-button-0')).toBeEnabled()
  await jm013Screenshot(page, '01-missing-words-review.png')
  await jm013PanelScreenshot(page, '01-panel-missing-words-review.png')
}

async function confirmFirstSegment({ page, taskId }: FlowContext): Promise<void> {
  await page.getByTestId('segment-confirm-button-0').click()
  const confirmDialog = page.getByTestId('segment-confirm-dialog-0')
  await expect(confirmDialog).toBeVisible()
  await expect(confirmDialog).toContainText(
    '请确认已试听本段：台词全部说完，没有明显长停顿，结尾没有截断。确认后才会允许继续生成或合成；此操作不会扣积分。',
  )
  await page.getByTestId('segment-confirm-cancel-0').click()
  await expect(confirmDialog).toHaveCount(0)
  await page.getByTestId('segment-confirm-button-0').click()
  await expect(confirmDialog).toBeVisible()
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/0/confirm'), 200, async () => {
    await page.getByTestId('segment-confirm-submit-0').click()
  })
  await expect(confirmDialog).toHaveCount(0)
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-confirmed-0')).toContainText('绑定当前版本 v1')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-review-count', '1')
  await expect(page.getByTestId('segment-review-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('segment-review-notice')).toContainText('已记录第1段试听确认')
  await expect(page.getByTestId('segment-review-blocked')).toContainText('第2段还没有视频')
  expect(await page.getByTestId('segment-file-input-1').isEnabled()).toBe(true)
}

async function reviewAndConfirmSecondSegment({ page, taskId, services }: FlowContext): Promise<void> {
  setSegmentReviewScenario(services, LINE)
  await uploadClipThroughUi(
    page,
    1,
    { name: '第二段偏低片段.mp4', mimeType: 'video/mp4', buffer: wavBytes(125, 2.4) },
    201,
  )
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/1/review'), 200, async () => {
    await page.getByTestId('segment-review-button-1').click()
  })
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('segment-missed-1')).toContainText('漏词：未发现')
  await expect(page.getByTestId('segment-silences-1')).toContainText('未检出')
  await expect(page.getByTestId('segment-voice-notice-1')).toContainText('偏低')
  await expect(page.getByTestId('segment-pitch-1')).toContainText('Hz')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('segment-review-ready')).toBeVisible()
  await page.getByTestId('segment-confirm-button-1').click()
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/1/confirm'), 200, async () => {
    await page.getByTestId('segment-confirm-submit-1').click()
  })
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-version-1-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'true')
  await jm013Screenshot(page, '02-both-segments-confirmed-pitch.png')
  await jm013PanelScreenshot(page, '02-panel-confirmed-pitch.png')
}

async function assertCorruptReplacementKeepsConfirmation({ page }: FlowContext): Promise<void> {
  const originalActiveId = await page.getByTestId('segment-card-0').getAttribute('data-active-version-id')
  expect(originalActiveId).toBeTruthy()
  await uploadClipThroughUi(
    page,
    0,
    {
      name: '损坏替换.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('synthetic-corrupt-fragment-not-video', 'utf8'),
    },
    400,
  )
  await expect(page.getByTestId('segment-review-notice')).toHaveAttribute('data-tone', 'error')
  await expect(page.getByTestId('segment-review-notice')).toContainText('无法正常解码')
  await expect(page.getByTestId('segment-review-error-hint')).toContainText('已保留原片段版本与已有试听确认')
  await expect(page.getByTestId('segment-card-0')).toHaveAttribute(
    'data-active-version-id',
    originalActiveId!,
  )
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-0-2')).toHaveCount(0)
  await expect(page.getByTestId('segment-confirmed-0')).toContainText('绑定当前版本 v1')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'true')
  await jm013Screenshot(page, '03-corrupt-replace-keeps-confirmation.png')
}

async function replaceFirstClipAndCheckReset({ page, services }: FlowContext): Promise<void> {
  setSegmentReviewScenario(services, LINE)
  await uploadClipThroughUi(
    page,
    0,
    { name: '替换片段240Hz.mp4', mimeType: 'video/mp4', buffer: wavBytes(240, 2.4) },
    201,
  )
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v2')
  await expect(page.getByTestId('segment-active-version-0')).toContainText('替换片段240Hz.mp4')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'false')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-review-0-1-0')).toContainText('公园散步')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-confirmed', 'false')
  await expect(page.getByTestId('segment-confirmed-0')).toHaveCount(0)
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-version-1-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('segment-blocker-0')).toContainText('尚未完成语音复核')
  await expect(page.getByTestId('segment-confirm-button-0')).toBeDisabled()
  await jm013Screenshot(page, '04-valid-replace-only-resets-segment.png')
  await jm013PanelScreenshot(page, '04-panel-valid-replace.png')
}

async function reviewAndConfirmReplacement({ page, taskId }: FlowContext): Promise<void> {
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/0/review'), 200, async () => {
    await page.getByTestId('segment-review-button-0').click()
  })
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('segment-voice-notice-0')).toContainText('偏高')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'true')
  await page.getByTestId('segment-confirm-button-0').click()
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/0/confirm'), 200, async () => {
    await page.getByTestId('segment-confirm-submit-0').click()
  })
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-confirmed-0')).toContainText('绑定当前版本 v2')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await jm013Screenshot(page, '05-v2-reviewed-and-confirmed.png')
}

async function restoreFirstVersion({ page, taskId }: FlowContext): Promise<void> {
  await actAndWaitForPath(page, 'POST', segmentTaskPath(taskId, 'segments/0/restore'), 200, async () => {
    await page.getByTestId('segment-version-restore-0-1').click()
  })
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v1')
  await expect(page.getByTestId('segment-active-version-0')).toContainText('首段片段.mp4')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-active', 'false')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-review-count', '1')
  await expect(page.getByTestId('segment-confirmed-0')).toContainText('绑定当前版本 v1')
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'confirmed')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('segment-review-notice')).toContainText('已恢复历史版本 v1')
  await jm013Screenshot(page, '06-restored-v1-history.png')
  await jm013PanelScreenshot(page, '06-panel-restored-v1.png')
}

async function assertPreviewAndNoSideEffects(
  { page, taskId, services, traffic, blocked }: FlowContext,
  activeId: string,
): Promise<void> {
  const grantResponse = await actAndWaitForPath(
    page,
    'POST',
    segmentTaskPath(taskId, 'segments/0/read-grants'),
    200,
    async () => {
      await page.getByTestId('segment-preview-button-0').click()
    },
  )
  const grantBody = (await grantResponse.json()) as {
    grant?: { versionId?: string; purpose?: string }
  }
  expect(grantBody.grant?.versionId).toBeTruthy()
  expect(grantBody.grant?.purpose).toBe('preview')
  await expect(page.getByTestId('segment-preview-player-0')).toBeVisible()
  await expect(page.getByTestId('segment-preview-player-0')).toHaveAttribute('data-version-id', activeId)

  const taskResponse = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${taskId}`,
    { headers: { Cookie: services.ownerCookie } },
  )
  expect(taskResponse.status).toBe(200)
  const taskBody = (await taskResponse.json()) as { task?: { spent?: number } }
  expect(taskBody.task?.spent).toBe(0)
  expect(traffic.requests.filter((request) => new URL(request.url).pathname.endsWith('/generate'))).toEqual(
    [],
  )
  expect(
    services.simulator.requests.filter((request) => request.path.includes('/v1/speech/syntheses')),
  ).toEqual([])
  await traffic.flush()
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}

test('JM-013 漏词、音高与静音复核、损坏替换保留确认、有效换片只重置该段并支持历史恢复', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  const taskId = await createSegmentReviewTask(services, {
    name: 'JM-013 片段复核主流程',
    segments: [LINE, LINE],
    voiceHz: 180,
  })
  await openNarrationPage(page, services, true)
  await openSegmentReviewTask(page, services, taskId)
  const context: FlowContext = { page, taskId, services, traffic, blocked }
  try {
    await assertInitialPanel(context)
    await uploadAndReviewMissingTail(context)
    await confirmFirstSegment(context)
    await reviewAndConfirmSecondSegment(context)
    await assertCorruptReplacementKeepsConfirmation(context)
    await replaceFirstClipAndCheckReset(context)
    await reviewAndConfirmReplacement(context)
    await restoreFirstVersion(context)
    const activeId = await page.getByTestId('segment-card-0').getAttribute('data-active-version-id')
    expect(activeId).toBeTruthy()
    await assertPreviewAndNoSideEffects(context, activeId!)
  } finally {
    resetSegmentReviewScenario(services)
  }
})

test('JM-013 只读成员可查看片段复核信息但所有写控件禁用且无写请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await createSegmentReviewTask(services, {
    name: 'JM-013 只读成员复核',
    segments: [LINE, LINE],
    voiceHz: 180,
  })
  await uploadSegmentViaApi(services, taskId, 0, wavBytes(180, 2.4), '只读首版.mp4')
  await uploadSegmentViaApi(services, taskId, 0, wavBytes(240, 2.4), '只读替换版.mp4')
  await loginNarration(page, services, services.viewerEmail)
  await openNarrationPage(page, services, false)
  await openSegmentReviewTask(page, services, taskId)
  try {
    await expect(page.getByTestId('segment-review-panel')).toHaveAttribute('data-can-write', 'false')
    await expect(page.getByTestId('segment-review-readonly')).toBeVisible()
    await expect(page.getByTestId('segment-review-readonly')).toContainText('只读成员')
    await expect(page.getByTestId('segment-review-policy')).toContainText('-40 dB')
    await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'unreviewed')
    await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v2')
    await expect(page.getByTestId('segment-active-version-0')).toContainText('只读替换版.mp4')
    await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'false')
    await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-active', 'true')
    await expect(page.getByTestId('segment-file-input-0')).toBeDisabled()
    await expect(page.getByTestId('segment-file-input-1')).toBeDisabled()
    await expect(page.getByTestId('segment-review-button-0')).toBeDisabled()
    await expect(page.getByTestId('segment-confirm-button-0')).toBeDisabled()
    await expect(page.getByTestId('segment-version-restore-0-1')).toBeDisabled()
    await expect(page.getByTestId('segment-version-restore-0-2')).toBeDisabled()
    await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'false')
    const writes = traffic.requests.filter(
      (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
    )
    expect(writes).toEqual([])
    const grants = traffic.requests.filter((request) =>
      new URL(request.url).pathname.endsWith('/read-grants'),
    )
    expect(grants).toEqual([])
    await jm013Screenshot(page, '07-viewer-readonly.png')
    await traffic.flush()
    await assertNoSecretLeak(page, traffic, services)
    expect(blocked).toEqual([])
  } finally {
    resetSegmentReviewScenario(services)
  }
})

test('JM-013 初筛通过后回读完成才可确认，旧试听弹窗不能确认替换片段', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  const taskId = await createSegmentReviewTask(services, { name: '试听版本并发替换', segments: [LINE] })
  await uploadSegmentViaApi(services, taskId, 0, wavBytes(180, 2.4), '首版.mp4')
  await openNarrationPage(page, services, true)
  await openSegmentReviewTask(page, services, taskId)
  setSegmentReviewScenario(services, LINE)
  const button = page.getByTestId('segment-confirm-button-0')
  const dialog = page.getByTestId('segment-confirm-dialog-0')
  const path = segmentTaskPath(taskId, 'segments/0/confirm')
  try {
    const { versionId, review } = await openReviewedDialog(page, services, taskId)
    await jm013PanelScreenshot(page, 'race-dialog.png')
    const replacementId = await reviewReplacement(services, taskId, review.request().postDataJSON())
    expect(replacementId).not.toBe(versionId)
    const rejected = await actAndWaitForPath(page, 'POST', path, 409, () =>
      page.getByTestId('segment-confirm-submit-0').click(),
    )
    expect(rejected.request().postDataJSON()).toEqual({ confirmed: true, versionId })
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('segment-review-notice')).toContainText('版本已变化')
    await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v2')
    await expect(page.getByTestId('segment-version-0-2')).toHaveAttribute('data-confirmed', 'false')
    await expect(button).toBeDisabled()
    await expect(page.getByTestId('segment-confirm-hint-0')).toContainText('请先试听当前版本')
    await jm013PanelScreenshot(page, 'race-rejected.png')
    await page.getByTestId('segment-preview-button-0').click()
    await expect(page.getByTestId('segment-preview-player-0')).toHaveAttribute(
      'data-version-id',
      replacementId,
    )
    await button.click()
    await expect(dialog).toHaveAttribute('data-version-id', replacementId)
    await expect(dialog).toContainText('v2')
    const accepted = await actAndWaitForPath(page, 'POST', path, 200, () =>
      page.getByTestId('segment-confirm-submit-0').click(),
    )
    expect(accepted.request().postDataJSON()).toEqual({ confirmed: true, versionId: replacementId })
    await expect(page.getByTestId('segment-confirmed-0')).toContainText('绑定当前版本 v2')
    await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'false')
    expect(blocked).toEqual([])
  } finally {
    resetSegmentReviewScenario(services)
  }
})
