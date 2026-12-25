import { expect, type Locator, type Page } from '@playwright/test'
import { expectNotice, type NarrationTraffic } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  getNarrationPromptsApi,
  getNarrationTaskApi,
  getReferenceStateApi,
  listAt,
  recordAt,
} from './jm-008-reference-web-flow.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import {
  COPY_TASK_NAME,
  PROMPT_OVERRIDE,
  SOURCE_TASK_NAME,
  asObject,
  clickAndConfirm,
  textOf,
} from './jm-008-reference-web-common.mts'

type ReferenceRow = { side: string; role: string; revision: number; asset: string }

async function editPromptAndRejectUnauthorizedAttach(
  page: Page,
  services: NarrationWebServices,
): Promise<void> {
  // Edit prompt for segment 1 -> v13 and prompt history entry copied with appearance copy.
  await expect(page.getByTestId('narration-prompt-text-1')).toBeVisible()
  await page.getByTestId('narration-prompt-text-1').fill(PROMPT_OVERRIDE)
  await clickAndAwait(page, page.getByTestId('narration-prompts-save'), 'PUT', '/prompts', 200)
  await expectNotice(page, 'ok', '提示词与拍摄约束已保存（v13）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v13')

  // Unauthorized platform version cannot be attached (cross-user / not granted).
  await page.getByTestId('jm-ref-product-attach-version').fill('pv_other_user_000')
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-ref-product-attach'),
    method: 'POST',
    suffix: '/attach',
    status: 403,
  })
  await expectNotice(page, 'error', '无权使用该参考素材版本')
  await expect(page.getByTestId('jm-ref-product-error')).toContainText('无权使用该参考素材版本')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v13')
  await page.getByTestId('jm-ref-product-attach-version').fill('')
  await services.screenshot(page, '09-unauthorized-attach-v13.png')
}

async function createAppearanceCopy(
  page: Page,
  sourceTaskId: string,
  traffic: NarrationTraffic,
): Promise<{ copiedTaskId: string; copyItem: Locator }> {
  // Appearance copy: local validation first (no request), then valid copy.
  await page.getByTestId('jm-appearance-copy-name').fill(COPY_TASK_NAME)
  await page.getByTestId('jm-appearance-copy-mode-2').selectOption('custom')
  const copyRequestsOf = (): number =>
    traffic.requests.filter((request) => request.url.includes('/copy-appearance')).length
  const copyRequestsBefore = copyRequestsOf()
  await page.getByTestId('jm-appearance-copy-submit').click()
  await expectNotice(page, 'error', '自定义服装须填写1至1000字')
  await expect(page.getByTestId('jm-appearance-copy-error')).toContainText('自定义服装须填写1至1000字')
  expect(copyRequestsOf()).toBe(copyRequestsBefore)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v13')

  await page.getByTestId('jm-appearance-copy-custom-2').fill('白色毛衣')
  await expect(page.getByTestId('jm-appearance-copy-mode-3')).toHaveValue('keep')
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-appearance-copy-submit'),
    method: 'POST',
    suffix: '/copy-appearance',
    status: 201,
  })
  await expectNotice(page, 'ok', '已复制换装任务（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expect(page.getByTestId('narration-task-name')).toHaveValue(COPY_TASK_NAME)
  const copyItems = page.getByTestId('jm-appearance-copy-item')
  await expect(copyItems).toHaveCount(1)
  const copyItem = copyItems.first()
  const copiedTaskId = (await copyItem.getAttribute('data-target-task-id')) ?? ''
  expect(copiedTaskId).toBeTruthy()
  expect(copiedTaskId).not.toBe(sourceTaskId)
  await expect(copyItem).toHaveAttribute('data-source-task-id', sourceTaskId)
  await expect(copyItem.getByTestId('jm-appearance-copy-budget')).toHaveText(
    '源预算 300 · 源已花费 0 · 目标预算 300 · 目标已花费 0 · 复制不计费（copied_without_charge）',
  )
  const copyPromptHistory = copyItem.getByTestId('jm-appearance-copy-prompt-history').locator('li')
  await expect(copyPromptHistory).toHaveCount(1)
  await expect(copyPromptHistory.first()).toHaveAttribute('data-reason', 'edit')
  await expect(copyPromptHistory.first()).toHaveAttribute('data-segment', '1')
  await expect(copyPromptHistory.first()).toContainText('v13 · 第 1 段 · 自定义修改')
  const map1 = copyItem.getByTestId('jm-appearance-copy-map-1')
  const map2 = copyItem.getByTestId('jm-appearance-copy-map-2')
  const map3 = copyItem.getByTestId('jm-appearance-copy-map-3')
  await expect(map1).toHaveAttribute('data-changed', 'false')
  await expect(map1).toHaveText('第 1 段 → 第 1 段 · 保持原服装')
  await expect(map2).toHaveAttribute('data-changed', 'true')
  await expect(map2).toHaveText('第 2 段 → 第 2 段 · 已换装')
  await expect(map3).toHaveAttribute('data-changed', 'false')
  await expect(map3).toHaveText('第 3 段 → 第 3 段 · 保持原服装')
  const copyRefRows = copyItem.getByTestId('jm-appearance-copy-reference')
  await expect(copyRefRows).toHaveCount(6)
  return { copiedTaskId, copyItem }
}

async function verifyAppearanceCopyTaskApi(
  page: Page,
  input: { services: NarrationWebServices; copiedTaskId: string },
): Promise<Record<string, unknown>> {
  // Web/API consistency for copied task references, prompts, budget and history.
  const copyRefs = await getReferenceStateApi(input.services, input.copiedTaskId)
  expect(copyRefs.task_version).toBe(1)
  const copyTask = await getNarrationTaskApi(input.services, input.copiedTaskId)
  expect(copyTask.version).toBe(1)
  expect(copyTask.kind).toBe('tour')
  expect(copyTask.name).toBe(COPY_TASK_NAME)
  expect(copyTask.budget).toBe(300)
  expect(copyTask.spent).toBe(0)
  const copiedSegments = listAt(copyTask, 'segments').map((entry) => asObject(entry, 'segment'))
  expect(copiedSegments).toHaveLength(3)
  expect(textOf(asObject(copiedSegments[0]?.tour, 'tour'), 'outfit_mode')).toBe('base')
  const copyOutfit2 = asObject(copiedSegments[1]?.tour, 'tour')
  expect(textOf(copyOutfit2, 'outfit_mode')).toBe('custom')
  expect(textOf(copyOutfit2, 'outfit_custom')).toBe('白色毛衣')
  const copyOutfit3 = asObject(copiedSegments[2]?.tour, 'tour')
  expect(textOf(copyOutfit3, 'outfit_mode')).toBe('custom')
  expect(textOf(copyOutfit3, 'outfit_custom')).toBe('红色连衣裙')
  for (const segment of copiedSegments) {
    expect(segment.file).toBeUndefined()
    expect(segment.status).toBeUndefined()
    expect(segment.cost).toBeUndefined()
  }
  const copyPrompts = await getNarrationPromptsApi(input.services, input.copiedTaskId)
  const copyPromptSegments = listAt(copyPrompts, 'segments').map((entry) => asObject(entry, 'prompt'))
  expect(textOf(copyPromptSegments[0] ?? {}, 'prompt')).toBe(PROMPT_OVERRIDE)
  expect(copyPromptSegments[0]?.is_custom).toBe(true)
  expect(copyPromptSegments[1]?.is_custom).toBe(false)
  const copyPromptApiHistory = listAt(copyPrompts, 'prompt_history')
  expect(copyPromptApiHistory).toHaveLength(1)
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue(PROMPT_OVERRIDE)
  return copyRefs
}

async function verifyCopiedReferences(input: {
  services: NarrationWebServices
  sourceTaskId: string
  copyRefs: Record<string, unknown>
}): Promise<{ expectedRefs: ReferenceRow[]; sourceRoles: Record<string, unknown> }> {
  const copyRoles = recordAt(input.copyRefs, 'references')
  const sourceRoles = recordAt(await getReferenceStateApi(input.services, input.sourceTaskId), 'references')
  const expectedSourceRefs: ReferenceRow[] = []
  const expectedTargetRefs: ReferenceRow[] = []
  for (const role of ['person', 'product', 'wardrobe'] as const) {
    const sourceView = asObject(sourceRoles[role], `source ${role}`)
    const copyView = asObject(copyRoles[role], `copy ${role}`)
    expect(copyView.revision).toBe(1)
    expect(textOf(copyView, 'status')).toBe('active')
    const sourceAsset = textOf(recordAt(sourceView, 'processed'), 'platform_version_id')
    const copyAsset = textOf(recordAt(copyView, 'processed'), 'platform_version_id')
    expect(copyAsset).toBe(sourceAsset)
    const copyHistory = listAt(copyView, 'history').map((entry) => asObject(entry, 'historyEntry'))
    expect(copyHistory).toHaveLength(1)
    expect(textOf(copyHistory[0] ?? {}, 'event')).toBe('copied_from')
    expect(textOf(copyHistory[0] ?? {}, 'source_task_id')).toBe(input.sourceTaskId)
    expectedSourceRefs.push({
      side: 'source',
      role,
      revision: Number(sourceView.revision),
      asset: sourceAsset,
    })
    expectedTargetRefs.push({ side: 'target', role, revision: 1, asset: copyAsset })
  }
  const expectedRefs = [...expectedSourceRefs, ...expectedTargetRefs]
  expect(expectedRefs.find((entry) => entry.side === 'source' && entry.role === 'product')?.revision).toBe(2)
  return { expectedRefs, sourceRoles }
}

async function verifyAppearanceCopyRecord(input: {
  copyRefs: Record<string, unknown>
  sourceTaskId: string
  copiedTaskId: string
  copyItem: Locator
}): Promise<void> {
  const copyRecords = listAt(input.copyRefs, 'appearance_copies').map((entry) =>
    asObject(entry, 'appearanceCopy'),
  )
  expect(copyRecords).toHaveLength(1)
  const copyRecord = copyRecords[0]!
  expect(textOf(copyRecord, 'copy_id')).toBe((await input.copyItem.getAttribute('data-copy-id')) ?? '')
  expect(textOf(copyRecord, 'source_task_id')).toBe(input.sourceTaskId)
  expect(textOf(copyRecord, 'target_task_id')).toBe(input.copiedTaskId)
  expect(asObject(copyRecord.budget, 'copyBudget')).toEqual({
    source_budget: 300,
    source_spent: 0,
    target_budget: 300,
    target_spent: 0,
    relation: 'copied_without_charge',
  })
  const copyRanking = listAt(copyRecord, 'segment_map').map((entry) => asObject(entry, 'map'))
  expect(copyRanking.map((entry) => [entry.source_index, entry.target_index, entry.outfit_changed])).toEqual([
    [0, 0, false],
    [1, 1, true],
    [2, 2, false],
  ])
  const copyRecordHistory = listAt(copyRecord, 'prompt_history').map((entry) =>
    asObject(entry, 'copyHistory'),
  )
  expect(copyRecordHistory).toHaveLength(1)
  expect('actorUserId' in (copyRecordHistory[0] ?? {})).toBe(false)
  expect(textOf(copyRecordHistory[0] ?? {}, 'nextOverride')).toBe(PROMPT_OVERRIDE)
  expect(listAt(copyRecord, 'source_references')).toHaveLength(3)
  expect(listAt(copyRecord, 'target_references')).toHaveLength(3)
}

async function verifyRenderedReferenceRows(copyItem: Locator, expectedRefs: ReferenceRow[]): Promise<void> {
  const copyRefRows = copyItem.getByTestId('jm-appearance-copy-reference')
  const renderedRefRows: ReferenceRow[] = []
  for (let index = 0; index < 6; index += 1) {
    const row = copyRefRows.nth(index)
    renderedRefRows.push({
      side: (await row.getAttribute('data-side')) ?? '',
      role: (await row.getAttribute('data-role')) ?? '',
      revision: Number(await row.getAttribute('data-revision')),
      asset: (await row.getAttribute('data-asset-version')) ?? '',
    })
  }
  expect(renderedRefRows).toEqual(expectedRefs)
}

async function verifyCopiedTaskCards(
  page: Page,
  input: { services: NarrationWebServices; sourceTaskId: string; expectedRefs: ReferenceRow[] },
): Promise<void> {
  // Target task cards show copied_from history and same asset versions as source.
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-person-history').locator('li')).toHaveCount(1)
  await expect(page.getByTestId('jm-ref-person-history').locator('li').first()).toHaveAttribute(
    'data-event',
    'copied_from',
  )
  await expect(page.getByTestId('jm-ref-person-history').locator('li').first()).toContainText(
    `复制自任务 ${input.sourceTaskId} r1`,
  )
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-product-history').locator('li').first()).toContainText(
    `复制自任务 ${input.sourceTaskId} r2`,
  )
  await expect(page.getByTestId('jm-ref-wardrobe-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-wardrobe-history').locator('li').first()).toContainText(
    `复制自任务 ${input.sourceTaskId} r1`,
  )
  await expect(page.getByTestId('jm-ref-product-summary')).toHaveAttribute(
    'data-processed-version',
    input.expectedRefs.find((entry) => entry.side === 'source' && entry.role === 'product')?.asset ?? '',
  )
  await page.getByTestId('jm-appearance-copy-section').scrollIntoViewIfNeeded()
  await input.services.screenshot(page, '10-appearance-copy-v1.png')
}

async function verifySourceUnchangedAndOpen(
  page: Page,
  input: {
    services: NarrationWebServices
    sourceTaskId: string
    copyItem: Locator
    sourceRoles: Record<string, unknown>
  },
): Promise<void> {
  // Source task remains unchanged and still owns its history/budget.
  const sourceRefs = await getReferenceStateApi(input.services, input.sourceTaskId)
  expect(sourceRefs.task_version).toBe(13)
  expect(listAt(sourceRefs, 'appearance_copies')).toHaveLength(0)
  const sourceTask = await getNarrationTaskApi(input.services, input.sourceTaskId)
  expect(sourceTask.version).toBe(13)
  expect(sourceTask.budget).toBe(300)
  expect(sourceTask.spent).toBe(0)
  const sourcePersonHistory = listAt(asObject(input.sourceRoles.person, 'source person'), 'history').map(
    (entry) => textOf(asObject(entry, 'entry'), 'event'),
  )
  expect(sourcePersonHistory).toEqual(['bound'])
  const sourceProductHistory = listAt(asObject(input.sourceRoles.product, 'source product'), 'history').map(
    (entry) => textOf(asObject(entry, 'entry'), 'event'),
  )
  expect(sourceProductHistory).toEqual(['bound', 'replaced'])

  await clickAndAwait(
    page,
    input.copyItem.getByTestId('jm-appearance-copy-open'),
    'GET',
    `/jm/tasks/${input.sourceTaskId}`,
    200,
  )
  await expect(page.getByTestId('narration-task-version')).toHaveText('v13')
  await expect(page.getByTestId('narration-task-name')).toHaveValue(SOURCE_TASK_NAME)
  await expect(page.getByTestId('jm-appearance-copy-item')).toHaveCount(0)
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-product-history').locator('li')).toHaveCount(2)
  await input.services.screenshot(page, '11-source-unchanged-v13.png')
}

export async function verifyCopyFlow(
  page: Page,
  input: { services: NarrationWebServices; sourceTaskId: string; traffic: NarrationTraffic },
): Promise<string> {
  await editPromptAndRejectUnauthorizedAttach(page, input.services)
  const created = await createAppearanceCopy(page, input.sourceTaskId, input.traffic)
  const copyRefs = await verifyAppearanceCopyTaskApi(page, {
    services: input.services,
    copiedTaskId: created.copiedTaskId,
  })
  const refs = await verifyCopiedReferences({
    services: input.services,
    sourceTaskId: input.sourceTaskId,
    copyRefs,
  })
  await verifyAppearanceCopyRecord({
    copyRefs,
    sourceTaskId: input.sourceTaskId,
    copiedTaskId: created.copiedTaskId,
    copyItem: created.copyItem,
  })
  await verifyRenderedReferenceRows(created.copyItem, refs.expectedRefs)
  await verifyCopiedTaskCards(page, {
    services: input.services,
    sourceTaskId: input.sourceTaskId,
    expectedRefs: refs.expectedRefs,
  })
  await verifySourceUnchangedAndOpen(page, {
    services: input.services,
    sourceTaskId: input.sourceTaskId,
    copyItem: created.copyItem,
    sourceRoles: refs.sourceRoles,
  })
  return created.copiedTaskId
}
