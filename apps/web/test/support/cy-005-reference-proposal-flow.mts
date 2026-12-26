import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { assertFramesLoaded, assetKey } from './cy-005-reference-analysis-flow.mts'
import { referenceScreenshot, type ReferenceWebServices } from './cy-005-reference-web-services.mts'

export type ProposalSnapshot = {
  proposalId: string
  invocationId: string
  analysisId: string
}

async function frameAttr(page: Page, index: number, name: string): Promise<string> {
  const frame = page.locator(`[data-testid="reference-frame"][data-index="${index}"]`)
  return (await frame.getAttribute(name)) ?? ''
}

async function assertModelTrace(page: Page, previousInvocationId?: string): Promise<string> {
  const trace = page.getByTestId('reference-trace')
  await expect(trace).toHaveAttribute('data-invoked', 'true')
  await expect(trace).toHaveAttribute('data-provider', 'http')
  await expect(trace).toHaveAttribute('data-model-id', 'vendor-l-style-proposal-v1')
  await expect(trace).toHaveAttribute('data-config-version', '1')
  await expect(trace).toHaveAttribute('data-profile-key', 'style-default')
  await expect(trace).toHaveAttribute('data-purpose', 'style.propose')
  await expect(trace).toHaveAttribute('data-status', 'succeeded')
  await expect(trace).toHaveAttribute('data-input-digest', /^[a-f0-9]{64}$/u)
  await expect(trace).toHaveAttribute('data-replayed', 'false')
  const invocationId = (await trace.getAttribute('data-invocation-id')) ?? ''
  assert.match(invocationId, /\S/u)
  if (previousInvocationId !== undefined) assert.notEqual(invocationId, previousInvocationId)
  await expect(trace).toContainText('http / vendor-l-style-proposal-v1')
  await expect(trace).toContainText('style-default')
  await expect(trace).toContainText('调用参数{}')
  assert.equal((await page.locator('body').innerText()).includes('credentialAlias'), false)
  return invocationId
}

async function assertReferenceSource(
  page: Page,
  services: ReferenceWebServices,
  video: ReferenceWebServices['videoA'],
): Promise<string> {
  const source = page.getByTestId('reference-proposal-source')
  await expect(source).toHaveAttribute('data-source-kind', 'reference')
  await expect(source).toHaveAttribute('data-analysis-id', /\S/u)
  await expect(source).toHaveAttribute('data-asset-id', video.assetId)
  await expect(source).toHaveAttribute('data-version-id', video.versionId)
  await expect(source).toHaveAttribute('data-source-sha256', video.sha256)
  await expect(source).toHaveAttribute('data-start-seconds', '0.5')
  await expect(source).toHaveAttribute('data-end-seconds', '2')
  await expect(source).toHaveAttribute('data-frame-count', '4')
  return (await source.getAttribute('data-analysis-id')) ?? ''
}

async function assertCitation(
  page: Page,
  position: number,
  frameIndex: number,
  frameSha: string,
  note: string,
): Promise<void> {
  const citation = page.getByTestId('reference-citation').nth(position)
  await expect(citation).toHaveAttribute('data-frame-index', String(frameIndex))
  await expect(citation).toHaveAttribute('data-sha256', frameSha)
  const actualSeconds = await frameAttr(page, frameIndex, 'data-actual-seconds')
  const versionId = await frameAttr(page, frameIndex, 'data-version-id')
  await expect(citation).toHaveAttribute('data-actual-seconds', actualSeconds)
  await expect(citation).toHaveAttribute('data-version-id', versionId)
  await expect(citation).toContainText(note)
  await expect(citation).toContainText(`帧 ${frameIndex + 1}`)
}

async function assertInitialEditor(page: Page): Promise<void> {
  await expect(page.getByTestId('reference-edit-title')).toHaveValue('参考片节奏提案')
  await expect(page.getByTestId('reference-edit-layout')).toHaveValue('stage-dark')
  await expect(page.getByTestId('reference-edit-palette')).toHaveValue('#121417, #f2efe9, #7fb7be')
  await expect(page.getByTestId('reference-edit-citations')).toHaveValue(
    '0: 首帧以暗场主体建立视觉重心\n2: 中段保持高对比字幕与安全边距',
  )
  await expect(page.getByTestId('reference-original')).toHaveAttribute('data-title', '参考片节奏提案')
  await expect(page.getByTestId('reference-history-item')).toHaveCount(1)
}

export async function generateModelProposal(
  page: Page,
  services: ReferenceWebServices,
): Promise<ProposalSnapshot> {
  const profile = page.getByTestId('reference-profile-select')
  await expect(profile).toHaveValue('style-default')
  await expect(profile).toHaveAttribute('data-profile-key', 'style-default')
  await page.getByTestId('reference-generate-proposal').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已通过统一模型网关生成风格提案')
  const item = page.locator('[data-testid="reference-proposal-item"][data-kind="reference"]')
  await expect(item).toHaveCount(1)
  await expect(item).toHaveAttribute('data-revision', '1')
  await expect(item).toHaveAttribute('data-current', 'true')
  await expect(item).toHaveAttribute('data-stale', 'false')
  await expect(item).toHaveAttribute('data-active', 'false')
  const proposalId = (await item.getAttribute('data-proposal-id')) ?? ''
  const detail = page.getByTestId('reference-proposal-detail')
  await expect(detail).toHaveAttribute('data-proposal-id', proposalId)
  await expect(detail).toHaveAttribute('data-kind', 'reference')
  await expect(detail).toHaveAttribute('data-revision', '1')
  await expect(detail).toHaveAttribute('data-profile-key', 'style-default')
  const invocationId = await assertModelTrace(page)
  const analysisId = await assertReferenceSource(page, services, services.videoA)
  const citations = page.getByTestId('reference-citation')
  await expect(citations).toHaveCount(2)
  await assertCitation(page, 0, 0, services.frameShaA, '首帧以暗场主体建立视觉重心')
  await assertCitation(page, 1, 2, services.frameShaA, '中段保持高对比字幕与安全边距')
  await assertInitialEditor(page)
  return { proposalId, invocationId, analysisId }
}

async function editModelProposal(
  page: Page,
  services: ReferenceWebServices,
  snapshot: ProposalSnapshot,
): Promise<void> {
  await page.getByTestId('reference-edit-title').fill('人工改后的暗场提案')
  await page.getByTestId('reference-edit-summary').fill('人工核对后的摘要')
  await page.getByTestId('reference-edit-layout').selectOption('atlas-route')
  await page.getByTestId('reference-edit-palette').fill('#111111, #eeeeee')
  await page.getByTestId('reference-edit-typography').fill('人工字体说明')
  await page.getByTestId('reference-edit-motion-notes').fill('手动推近\n字幕保持')
  await page.getByTestId('reference-edit-citations').fill('1: 第二帧补充引用\n3: 末帧收尾引用')
  await page.getByTestId('reference-edit-save').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已保存风格提案修订 v2')
  const detail = page.getByTestId('reference-proposal-detail')
  await expect(detail).toHaveAttribute('data-proposal-id', snapshot.proposalId)
  await expect(detail).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('reference-revision')).toHaveText('修订 v2')
  await expect(page.getByTestId('reference-edit-title')).toHaveValue('人工改后的暗场提案')
  await expect(page.getByTestId('reference-edit-layout')).toHaveValue('atlas-route')
  await expect(page.getByTestId('reference-original')).toHaveAttribute('data-title', '参考片节奏提案')
  const history = page.getByTestId('reference-history-item')
  await expect(history).toHaveCount(2)
  await expect(history.nth(1)).toHaveAttribute('data-revision', '2')
  await expect(history.nth(1)).toHaveAttribute('data-title', '人工改后的暗场提案')
  await expect(page.getByTestId('reference-trace')).toHaveAttribute(
    'data-invocation-id',
    snapshot.invocationId,
  )
  await expect(page.getByTestId('reference-citation')).toHaveCount(2)
  await assertCitation(page, 0, 1, services.frameShaA, '第二帧补充引用')
  await assertCitation(page, 1, 3, services.frameShaA, '末帧收尾引用')
}

export async function editAndActivateModelProposal(
  page: Page,
  services: ReferenceWebServices,
  snapshot: ProposalSnapshot,
): Promise<void> {
  await editModelProposal(page, services, snapshot)
  await page.getByTestId('reference-activate').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已启用「人工改后的暗场提案」。')
  await expect(page.getByTestId('reference-proposal-detail')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('reference-activate')).toBeDisabled()
  await expect(page.getByTestId('reference-current-source')).toHaveAttribute(
    'data-active-proposal-id',
    snapshot.proposalId,
  )
  const item = page.locator(
    `[data-testid="reference-proposal-item"][data-proposal-id="${snapshot.proposalId}"]`,
  )
  await expect(item).toHaveAttribute('data-active', 'true')
  await expect(item).toHaveAttribute('data-revision', '2')
  await referenceScreenshot(page, '03-reference-model-proposal.png')
}

async function analyzeSecondReference(
  page: Page,
  services: ReferenceWebServices,
  oldBindingKey: string,
): Promise<void> {
  await page.getByTestId('reference-asset-select').selectOption(assetKey(services.videoB))
  await page.getByTestId('reference-start-seconds').fill('0.5')
  await page.getByTestId('reference-end-seconds').fill('2')
  await page.getByTestId('reference-analyze').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已分析 reference-b.mp4')
  const panel = page.getByTestId('reference-frames-panel')
  await expect(panel).toHaveAttribute('data-source-version-id', services.videoB.versionId)
  await assertFramesLoaded(page, services, services.frameShaB)
  const source = page.getByTestId('reference-current-source')
  await expect(source).toHaveAttribute('data-kind', 'reference')
  await expect(source).toHaveAttribute('data-active-proposal-id', '')
  const newBindingKey = (await source.getAttribute('data-binding-key')) ?? ''
  assert.match(newBindingKey, /^[a-f0-9]{64}$/u)
  assert.notEqual(newBindingKey, oldBindingKey)
}

async function assertStaleProposal(
  page: Page,
  services: ReferenceWebServices,
  oldSnapshot: ProposalSnapshot,
): Promise<void> {
  const oldItem = page.locator(
    `[data-testid="reference-proposal-item"][data-proposal-id="${oldSnapshot.proposalId}"]`,
  )
  await expect(oldItem).toHaveAttribute('data-current', 'false')
  await expect(oldItem).toHaveAttribute('data-stale', 'true')
  await expect(oldItem).toHaveAttribute('data-active', 'false')
  await oldItem.click()
  const detail = page.getByTestId('reference-proposal-detail')
  await expect(detail).toHaveAttribute('data-proposal-id', oldSnapshot.proposalId)
  await expect(detail).toHaveAttribute('data-stale', 'true')
  await expect(detail).toHaveAttribute('data-current', 'false')
  await expect(detail).toHaveAttribute('data-active', 'false')
  await expect(page.getByTestId('reference-stale-note')).toContainText('不可启用')
  await expect(page.getByTestId('reference-activate')).toBeDisabled()
  const source = page.getByTestId('reference-proposal-source')
  await expect(source).toHaveAttribute('data-asset-id', services.videoA.assetId)
  await expect(source).toHaveAttribute('data-version-id', services.videoA.versionId)
  await expect(source).toHaveAttribute('data-analysis-id', oldSnapshot.analysisId)
  await expect(page.getByTestId('reference-trace')).toHaveAttribute(
    'data-invocation-id',
    oldSnapshot.invocationId,
  )
}

export async function switchReferenceAndAssertStale(
  page: Page,
  services: ReferenceWebServices,
  oldSnapshot: ProposalSnapshot,
): Promise<void> {
  const source = page.getByTestId('reference-current-source')
  const oldBindingKey = (await source.getAttribute('data-binding-key')) ?? ''
  await analyzeSecondReference(page, services, oldBindingKey)
  await assertStaleProposal(page, services, oldSnapshot)
  await referenceScreenshot(page, '04-switch-stale-proposal.png')
}

async function generateNewSourceProposal(
  page: Page,
  services: ReferenceWebServices,
  oldSnapshot: ProposalSnapshot,
): Promise<ProposalSnapshot> {
  await page.getByTestId('reference-generate-proposal').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已通过统一模型网关生成风格提案')
  await expect(page.getByTestId('reference-proposal-item')).toHaveCount(3)
  const detail = page.getByTestId('reference-proposal-detail')
  const proposalId = (await detail.getAttribute('data-proposal-id')) ?? ''
  assert.notEqual(proposalId, oldSnapshot.proposalId)
  await expect(detail).toHaveAttribute('data-kind', 'reference')
  await expect(detail).toHaveAttribute('data-current', 'true')
  await expect(detail).toHaveAttribute('data-stale', 'false')
  const invocationId = await assertModelTrace(page, oldSnapshot.invocationId)
  const analysisId = await assertReferenceSource(page, services, services.videoB)
  assert.notEqual(analysisId, oldSnapshot.analysisId)
  await expect(page.getByTestId('reference-citation')).toHaveCount(2)
  await assertCitation(page, 0, 0, services.frameShaB, '首帧以暗场主体建立视觉重心')
  await assertCitation(page, 1, 2, services.frameShaB, '中段保持高对比字幕与安全边距')
  const oldItem = page.locator(
    `[data-testid="reference-proposal-item"][data-proposal-id="${oldSnapshot.proposalId}"]`,
  )
  await expect(oldItem).toHaveAttribute('data-current', 'false')
  await expect(oldItem).toHaveAttribute('data-stale', 'true')
  await expect(oldItem).toHaveAttribute('data-active', 'false')
  return { proposalId, invocationId, analysisId }
}

export async function createAndActivateNewSourceProposal(
  page: Page,
  services: ReferenceWebServices,
  oldSnapshot: ProposalSnapshot,
): Promise<void> {
  const newSnapshot = await generateNewSourceProposal(page, services, oldSnapshot)
  await page.getByTestId('reference-activate').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已启用「参考片节奏提案」。')
  await expect(page.getByTestId('reference-proposal-detail')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('reference-current-source')).toHaveAttribute(
    'data-active-proposal-id',
    newSnapshot.proposalId,
  )
  const newItem = page.locator(
    `[data-testid="reference-proposal-item"][data-proposal-id="${newSnapshot.proposalId}"]`,
  )
  await expect(newItem).toHaveAttribute('data-active', 'true')
  const oldItem = page.locator(
    `[data-testid="reference-proposal-item"][data-proposal-id="${oldSnapshot.proposalId}"]`,
  )
  await expect(oldItem).toHaveAttribute('data-active', 'false')
  await referenceScreenshot(page, '05-new-source-proposal-active.png')
  await reopenReferenceStudy(page, services)
}

async function reopenReferenceStudy(page: Page, services: ReferenceWebServices): Promise<void> {
  await page.getByTestId('reference-asset-select').selectOption(assetKey(services.videoB))
  await page.getByTestId('reference-start-seconds').fill('0.25')
  await page.getByTestId('reference-end-seconds').fill('1.75')
  await page.getByTestId('reference-analyze').click()
  await expect(page.getByTestId('reference-notice')).toContainText('0.25–1.75')
  await page.reload()
  const frames = page.getByTestId('reference-frames-panel')
  await expect(frames).toHaveAttribute('data-source-version-id', services.videoB.versionId)
  await expect(page.getByTestId('reference-start-seconds')).toHaveValue('0.25')
  await expect(page.getByTestId('reference-end-seconds')).toHaveValue('1.75')
  await expect(page.getByTestId('reference-asset-select')).toHaveValue(assetKey(services.videoB))
  await assertFramesLoaded(page, services, services.frameShaB)
  await referenceScreenshot(page, '06-bound-study-reopened.png')
}
