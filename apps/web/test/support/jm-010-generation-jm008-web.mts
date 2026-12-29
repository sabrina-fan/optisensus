import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import type { JmGenerationAttempt } from '../../lib/jm-generation-types.ts'
import { syntheticPng } from '../../../api/test/support/jm-006-http-fixtures.mts'
import { expectNotice, loginNarration } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import {
  PRODUCT_IMAGE_CROP,
  PERSON_CROP,
  PERSON_TRIM,
  fillCrop,
  uploadReference,
} from './jm-008-reference-web-common.mts'
import { getReferenceStateApi, recordAt, syntheticReferenceVideo } from './jm-008-reference-web-flow.mts'
import {
  WEB_GEN_PROFILE,
  WEB_GEN_SEGMENT_1,
  WEB_GEN_SEGMENT_2,
  createGenerationTaskViaApi,
  getBudgetViaApi,
  getGenerationViaApi,
  getSegmentReviewsViaApi,
  getTaskViaApi,
  openGenerationTask,
} from './jm-010-generation-web-flow.mts'
import {
  extractTailFrameForSecondSegment,
  submitFirstNarrationSegment,
} from './jm-010-generation-web-steps.mts'

type JsonRecord = Record<string, unknown>

async function captureElement(
  page: Page,
  services: NarrationWebServices,
  testId: string,
  name: string,
): Promise<void> {
  const locator = page.getByTestId(testId)
  await locator.scrollIntoViewIfNeeded()
  await locator.screenshot({ path: resolve(services.screenshotDir, name) })
}

async function uploadPersonViaUi(page: Page, color: string): Promise<void> {
  await fillCrop(page, 'jm-ref-person', PERSON_CROP)
  await page.getByTestId('jm-ref-person-trim-start').fill(PERSON_TRIM.start)
  await page.getByTestId('jm-ref-person-trim-duration').fill(PERSON_TRIM.duration)
  await uploadReference(page, 'person', {
    name: `person-${color}.mp4`,
    mimeType: 'video/mp4',
    buffer: syntheticReferenceVideo({ width: 720, height: 1280, seconds: 12, color, audioHz: 440 }),
  })
}

async function uploadProductViaUi(page: Page): Promise<void> {
  await fillCrop(page, 'jm-ref-product', PRODUCT_IMAGE_CROP)
  await uploadReference(page, 'product', {
    name: 'product-cover.png',
    mimeType: 'image/png',
    buffer: syntheticPng(800, 600, [40, 120, 200]),
  })
}

async function submitBlockedSecondSegment(
  page: Page,
  taskId: string,
  expectedCode: 'JM_SEGMENT_REVIEW_REQUIRED' | 'JM_GENERATION_REFERENCE_INVALID',
): Promise<void> {
  const reason = expectedCode === 'JM_SEGMENT_REVIEW_REQUIRED' ? '复核确认' : '重新确认'
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/generation/submit`),
  )
  await page.getByTestId('narration-generation-submit-2').click()
  const response = await responsePromise
  expect(response.status()).toBe(409)
  const body = (await response.json()) as { code?: string; message?: string }
  expect(body.code).toBe(expectedCode)
  expect(body.message).toContain(reason)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'error')
  await expect(page.getByTestId('narration-generation-notice')).toContainText(reason)
}

async function reconfirmThroughUi(
  page: Page,
  taskId: string,
  expectedVersion: number,
): Promise<Record<string, unknown>> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/references/reconfirm`),
  )
  await page.getByTestId('jm-reference-reconfirm-button').click()
  const response = await responsePromise
  expect(response.status()).toBe(200)
  const body = (await response.json()) as JsonRecord
  assert.equal(body.changed, true)
  assert.deepEqual(body.confirmed_segment_indexes, [1])
  assert.deepEqual(body.unchanged_segment_indexes, [0])
  assert.deepEqual(body.pending_reconfirm_segment_indexes, [])
  assert.equal(body.task_version, expectedVersion + 1)
  await expect(page.getByTestId('jm-reference-reconfirm-status')).toHaveText('所有未冻结分段均已确认当前参考')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeDisabled()
  await expectNotice(page, 'ok', `已重新确认受影响分段：第 2 段（v${String(body.task_version)}）`)
  return body
}

async function submitSecondGeneration(page: Page, taskId: string): Promise<JmGenerationAttempt> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/generation/submit`),
  )
  await page.getByTestId('narration-generation-submit-2').click()
  const response = await responsePromise
  expect(response.status()).toBe(200)
  const body = (await response.json()) as { replayed: boolean; attempt: JmGenerationAttempt }
  assert.equal(body.replayed, false)
  return body.attempt
}

async function submitSecondAndAssertReferences(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<JmGenerationAttempt> {
  const state = await getReferenceStateApi(services, taskId)
  const person = recordAt(recordAt(state, 'references'), 'person')
  const product = recordAt(recordAt(state, 'references'), 'product')
  const personProcessed = recordAt(person, 'processed')
  const productProcessed = recordAt(product, 'processed')
  const attempt = await submitSecondGeneration(page, taskId)
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.segmentIndex, 2)
  assert.equal(attempt.resolution, '480p')
  assert.equal(attempt.parameters.draft, true)
  assert.equal(attempt.parameters.omniReferenceTaskType, 'reference')
  assert.deepEqual(
    attempt.references.map((reference) => reference.label),
    ['person', 'tail_frame', 'voice', 'product'],
  )
  const personRef = attempt.references[0]!
  assert.equal(personRef.role, 'reference')
  assert.equal(personRef.platformVersionId, personProcessed.platform_version_id)
  assert.equal(personRef.digest, personProcessed.sha256)
  assert.equal(personRef.referenceRevision, 2)
  assert.ok(personRef.referenceId)
  assert.equal(personRef.holderId, `jm-ref:${personRef.referenceId}:2`)
  const productRef = attempt.references[3]!
  assert.equal(productRef.role, 'reference')
  assert.equal(productRef.platformVersionId, productProcessed.platform_version_id)
  assert.equal(productRef.digest, productProcessed.sha256)
  assert.equal(productRef.referenceRevision, 1)
  assert.ok(productRef.referenceId)
  assert.equal(productRef.holderId, `jm-ref:${productRef.referenceId}:1`)
  const tailRef = attempt.references[1]!
  assert.equal(tailRef.role, 'reference')
  assert.equal(tailRef.label, 'tail_frame')
  await expect(page.getByTestId('narration-generation-state-2')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-references-2')).toHaveAttribute(
    'data-reference-labels',
    'person,tail_frame,voice,product',
  )
  const trace = page.getByTestId('narration-generation-reference-trace-2')
  await expect(trace).toContainText(
    `人物 ${String(personProcessed.platform_version_id)}（r2，${String(personRef.referenceId)}，holder ${String(personRef.holderId)}）`,
  )
  await expect(trace).toContainText(
    `产品 ${String(productProcessed.platform_version_id)}（r1，${String(productRef.referenceId)}，holder ${String(productRef.holderId)}）`,
  )
  await expect(trace).toContainText('第一段尾帧')
  const persisted = (await getGenerationViaApi(services, taskId)).attempts.find(
    (entry) => entry.attemptId === attempt.attemptId,
  )
  assert.ok(persisted)
  assert.deepEqual(persisted.references, attempt.references)
  return attempt
}

async function createAndPrepareReferenceTask(page: Page, services: NarrationWebServices): Promise<string> {
  const taskId = await createGenerationTaskViaApi(services, {
    name: 'JM-010 参考联调与重新确认',
    profileKey: WEB_GEN_PROFILE,
    segments: [
      { text: WEB_GEN_SEGMENT_1, duration: 5 },
      { text: WEB_GEN_SEGMENT_2, duration: 6 },
    ],
  })
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('未绑定')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeDisabled()
  await uploadPersonViaUi(page, 'teal')
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r1')
  await uploadProductViaUi(page)
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  return taskId
}

function submitCount(services: NarrationWebServices): number {
  return services.simulator.operations.filter((operation) => operation.kind === 'submit').length
}

async function generationEffects(services: NarrationWebServices, taskId: string) {
  return {
    spent: (await getTaskViaApi(services, taskId)).spent,
    budget: await getBudgetViaApi(services, taskId),
    attempts: (await getGenerationViaApi(services, taskId)).attempts,
    reviews: (await getSegmentReviewsViaApi(services, taskId)).segments,
    submits: submitCount(services),
  }
}

async function assertReferencesLocked(page: Page): Promise<void> {
  await expect(page.getByTestId('jm-reference-locked')).toContainText('重新制作')
  for (const role of ['person', 'product', 'wardrobe']) {
    for (const action of ['input', 'upload', 'attach-version', 'attach', 'remove']) {
      await expect(page.getByTestId(`jm-ref-${role}-${action}`)).toBeDisabled()
    }
  }
  await expect(page.getByTestId('jm-ref-person-preview')).toBeEnabled()
  await expect(page.getByTestId('jm-ref-product-preview')).toBeEnabled()
  await expect(page.getByTestId('narration-task-restart')).toBeEnabled()
}

// 参考重新确认后，第二段从平台价目切到渠道原单报价。其余所有金额、账本、派单和版本不变。
function assertReconfirmed(
  before: Awaited<ReturnType<typeof generationEffects>>,
  after: Awaited<ReturnType<typeof generationEffects>>,
) {
  const initial = before.budget.rows[1]!
  const row = after.budget.rows[1]!
  assert.equal(initial.price_version, null)
  assert.equal(initial.basis, '按平台价目 v1（480p 0.000050 元/秒 × 6 秒）估算，提交前重新核价')
  assert.deepEqual(initial.estimated_amount_cny, { currency: 'CNY', amount: '0.000300' })
  assert.equal(typeof row.video_signature, 'string')
  assert.match(String(row.video_signature), /^[a-f0-9]{64}$/u)
  const expected = structuredClone(before)
  Object.assign(expected.budget.rows[1]!, {
    basis: '渠道报价，按实际账单结算',
    price_source: 'provider',
    price_version: 'jm-web-v1',
    video_signature: row.video_signature,
  })
  assert.deepEqual(after, expected)
}
export async function runGenerationReferenceReconfirmWebScenario(
  page: Page,
  services: NarrationWebServices,
): Promise<string> {
  const taskId = await createAndPrepareReferenceTask(page, services)
  const taskBefore = await getTaskViaApi(services, taskId)
  const before = await generationEffects(services, taskId)
  assert.equal(before.spent, 0)
  assert.deepEqual(before.attempts, [])
  const original = recordAt(recordAt(await getReferenceStateApi(services, taskId), 'references'), 'person')
  await expect(page.getByTestId('jm-ref-person-input')).toBeEnabled()
  await uploadPersonViaUi(page, 'gold')
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r2')
  await expect(page.getByTestId('jm-reference-reconfirm-status')).toContainText('待重新确认分段：第 2 段')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeEnabled()
  const staleState = await getReferenceStateApi(services, taskId)
  assert.deepEqual(staleState.pending_reconfirm_segment_indexes, [1])
  const taskAfter = await getTaskViaApi(services, taskId)
  assert.equal(taskAfter.version, Number(taskBefore.version) + 1)
  const updated = recordAt(recordAt(staleState, 'references'), 'person')
  const processed = recordAt(updated, 'processed')
  assert.notEqual(processed.platform_version_id, recordAt(original, 'processed').platform_version_id)
  assert.deepEqual(await generationEffects(services, taskId), before)
  await page.getByTestId('jm-reference-reconfirm').scrollIntoViewIfNeeded()
  await services.screenshot(page, '10-reference-reconfirm-stale.png')
  await captureElement(page, services, 'jm-reference-reconfirm', '10-reference-reconfirm-stale-focus.png')

  await expect(page.getByTestId('narration-generation-submit-2')).toBeEnabled()
  // 口播先校验首段确认和尾帧，再校验后段参考。
  await submitBlockedSecondSegment(page, taskId, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.deepEqual(await generationEffects(services, taskId), before)
  const panel = page.getByTestId('narration-generation-panel')
  const attempt1 = await submitFirstNarrationSegment(page, services, taskId, panel)
  await assertReferencesLocked(page)
  await extractTailFrameForSecondSegment(page, services, taskId, panel, attempt1)
  const ready = await generationEffects(services, taskId)
  assert.equal(ready.submits, before.submits + 1)
  const first = await getTaskViaApi(services, taskId)
  const tail = recordAt(recordAt(first, 'tail_frame'), 'cache')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeEnabled()
  await submitBlockedSecondSegment(page, taskId, 'JM_GENERATION_REFERENCE_INVALID')
  assert.deepEqual(await generationEffects(services, taskId), ready)
  assert.deepEqual((await getReferenceStateApi(services, taskId)).pending_reconfirm_segment_indexes, [1])

  await reconfirmThroughUi(page, taskId, Number(first.version))
  await assertReferencesLocked(page)
  assertReconfirmed(ready, await generationEffects(services, taskId))
  const confirmedState = await getReferenceStateApi(services, taskId)
  assert.deepEqual(confirmedState.pending_reconfirm_segment_indexes, [])
  await page.getByTestId('jm-reference-reconfirm').scrollIntoViewIfNeeded()
  await services.screenshot(page, '11-reference-reconfirmed.png')
  await captureElement(page, services, 'jm-reference-reconfirm', '11-reference-reconfirmed-focus.png')

  await expect(page.getByTestId('narration-generation-submit-2')).toBeEnabled()
  const second = await submitSecondAndAssertReferences(page, services, taskId)
  assert.equal(second.references[0]!.platformVersionId, processed.platform_version_id)
  assert.equal(second.references[1]!.digest, tail.image_sha256)
  assert.equal(submitCount(services), before.submits + 2)
  await expect(page.getByTestId('narration-generation-reference-trace-2')).toBeVisible()
  await page.getByTestId('narration-generation-reference-trace-2').scrollIntoViewIfNeeded()
  await services.screenshot(page, '12-reference-generated.png')
  await captureElement(page, services, 'narration-generation-segment-2', '12-reference-generated-focus.png')
  return taskId
}
