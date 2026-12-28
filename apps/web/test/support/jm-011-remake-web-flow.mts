import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page, type Response } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { LINE, setSegmentReviewScenario } from './jm-013-segment-review-web-flow.mts'
import {
  createGenerationTaskViaApi,
  getBudgetViaApi,
  getGenerationViaApi,
  ownerApi,
  seedGeneratedArtifact,
  type BudgetSummary,
} from './jm-010-generation-web-flow.mts'
import {
  composeViaApi,
  readFinalState,
  readTaskVersion,
  reviewClipViaApi,
  uploadClipViaApi,
} from './jm-014-composition-web-flow.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import type { JmGenerationAttempt, JmGenerationView } from '../../lib/jm-generation-types.ts'
import type { JmFinalCompositionsState } from '../../lib/jm-final-types.ts'

export const JM011_SCREENSHOT_DIR = resolve(
  root,
  process.env.JM_PROGRESS_EVIDENCE === '1'
    ? '.cache/jm-progress/legacy11'
    : '.scratch/delivery/evidence/JM-011',
)

export async function jm011Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM011_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: resolve(JM011_SCREENSHOT_DIR, name), fullPage: true })
}

export async function jm011PanelScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM011_SCREENSHOT_DIR, { recursive: true })
  const panel = page.getByTestId('narration-generation-panel')
  await panel.scrollIntoViewIfNeeded()
  await panel.screenshot({ path: resolve(JM011_SCREENSHOT_DIR, name) })
}

export async function jm011CompositionScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM011_SCREENSHOT_DIR, { recursive: true })
  const panel = page.getByTestId('final-composition-panel')
  await panel.scrollIntoViewIfNeeded()
  await panel.screenshot({ path: resolve(JM011_SCREENSHOT_DIR, name) })
}

export type RemakePreviewLite = {
  taskId: string
  taskVersion: number
  segmentIndex: number
  eligible: boolean
  blockers: { code: string; message: string }[]
  currentVersion: {
    versionId: string
    versionNumber: number
    sha256: string
    fileName: string
    contentType: string
    byteSize: number
  } | null
  nextVersionNumber: number
  relation: string
  otherSegments: {
    segmentIndex: number
    activeVersionId: string | null
    versionNumber: number | null
    sha256: string | null
    fileName: string | null
    byteSize: number | null
    unchanged: boolean
  }[]
  plan: {
    resolution: string
    aspectRatio: string
    durationSec: number
    mode: string
    prompt: string
  } | null
  model: { profileKey: string; configVersion: number; modelId: string } | null
  cost: {
    unit: string
    additionalEstimatedAmount: number | null
    pricingStatus: string
    pricingRuleId: string | null
    pricingRuleVersion: number | null
    ratePerSecond: number | null
    taskBudget: number
    committedAmount: number
    remainingBefore: number
    remainingAfter: number | null
    accountAvailableBefore: number | null
    accountAvailableAfter: number | null
    shortfall: number
    accountShortfall: number
  }
  composition: {
    latestCompositionId: string | null
    latestVersionNumber: number | null
    latestStatus: 'current' | 'historical' | null
    latestHistoricalReason: 'segment_changed' | 'superseded' | null
    latestStaleSegments: {
      segmentIndex: number
      composedVersionNumber: number
      activeVersionNumber: number | null
    }[]
    afterStatus: 'current' | 'historical' | null
    afterHistoricalReason: 'segment_changed' | 'superseded' | null
    afterStaleSegments: {
      segmentIndex: number
      composedVersionNumber: number
      activeVersionNumber: number | null
    }[]
    becomesHistorical: boolean
  } | null
  previewSignature: string
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function generationApiPath(services: NarrationWebServices, taskId: string, suffix = ''): string {
  const base = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${taskId}/generation`
  return `${base}${suffix}`
}

export async function refreshGenerationViaApi(
  services: NarrationWebServices,
  taskId: string,
  body: { attemptId?: string; expectedVersion?: number } = {},
): Promise<{ generation: JmGenerationView; attempt: JmGenerationAttempt }> {
  const response = await ownerApi(services, 'POST', generationApiPath(services, taskId, '/refresh'), body)
  assert.equal(response.status, 200, `API 查单失败: ${response.text}`)
  const generation = response.body.generation as unknown as JmGenerationView | undefined
  const attempt = response.body.attempt as unknown as JmGenerationAttempt | undefined
  assert.ok(generation && attempt, `查单响应缺少 generation 或 attempt: ${response.text}`)
  return { generation, attempt }
}

export async function readBudget(services: NarrationWebServices, taskId: string): Promise<BudgetSummary> {
  return getBudgetViaApi(services, taskId)
}

export function submitOperationCount(services: NarrationWebServices): number {
  return services.simulator.operations.filter((operation) => operation.kind === 'submit').length
}

export async function prepareAsyncRecoveryTask(
  services: NarrationWebServices,
  profileKey: string,
  input: { name: string; idempotencyKey: string },
): Promise<{ taskId: string; pending: JmGenerationAttempt }> {
  const taskId = await createGenerationTaskViaApi(services, {
    name: input.name,
    profileKey,
    segments: [
      { text: LINE, duration: 5 },
      { text: LINE, duration: 6 },
    ],
  })
  const task = await ownerApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${taskId}`,
  )
  assert.equal(task.status, 200, `读取任务失败: ${task.text}`)
  const response = await ownerApi(services, 'POST', generationApiPath(services, taskId, '/submit'), {
    segmentIndex: 1,
    expectedVersion: (task.body.task as { version: number }).version,
    idempotencyKey: input.idempotencyKey,
  })
  assert.equal(response.status, 200, `API 提交生成失败: ${response.text}`)
  const attempt = response.body.attempt as unknown as JmGenerationAttempt | undefined
  assert.ok(attempt, `提交生成响应缺少 attempt: ${response.text}`)
  return { taskId, pending: attempt }
}

export async function prepareManualComposedTask(
  services: NarrationWebServices,
  input: { name: string; red4: Buffer; blue4: Buffer },
): Promise<{
  taskId: string
  composition: JmFinalCompositionsState['compositions'][number]
  finalState: JmFinalCompositionsState
}> {
  const taskId = await createGenerationTaskViaApi(services, {
    name: input.name,
    profileKey: 'video-generation',
    segments: [
      { text: LINE, duration: 5 },
      { text: LINE, duration: 6 },
    ],
  })
  await uploadClipViaApi(services, taskId, 0, input.red4, '首段红4秒.mp4')
  await uploadClipViaApi(services, taskId, 1, input.blue4, '第二段蓝4秒.mp4')
  setSegmentReviewScenario(services, LINE)
  await reviewClipViaApi(services, taskId, 0)
  await reviewClipViaApi(services, taskId, 1)
  const version = await readTaskVersion(services, taskId)
  const { composition } = await composeViaApi(services, taskId, version)
  const finalState = await readFinalState(services, taskId)
  assert.equal(finalState.currentCompositionId, composition.compositionId)
  return { taskId, composition, finalState }
}

export async function previewRemakeThroughUi(
  page: Page,
  taskId: string,
  segmentIndex: number,
): Promise<RemakePreviewLite> {
  const response = await clickAndAwait(
    page,
    page.getByTestId(`narration-generation-remake-preview-${segmentIndex}`),
    'GET',
    `/tasks/${taskId}/generation/remake-preview`,
    200,
  )
  expect(new URL(response.url()).searchParams.get('segmentIndex')).toBe(String(segmentIndex))
  const body = (await response.json()) as { status: string; preview: RemakePreviewLite }
  expect(body.status).toBe('ok')
  return body.preview
}

export async function confirmRemakeThroughUi(
  page: Page,
  taskId: string,
  segmentIndex: number,
  expectedStatus: number,
): Promise<Response> {
  return clickAndAwait(
    page,
    page.getByTestId(`narration-remake-confirm-${segmentIndex}`),
    'POST',
    `/tasks/${taskId}/generation/remake`,
    expectedStatus,
  )
}

export async function downloadSegmentThroughUi(
  page: Page,
  segmentIndex: number,
): Promise<{ suggestedFilename: string; bytes: Buffer }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(`narration-generation-download-${segmentIndex}`).click(),
  ])
  const path = await download.path()
  assert.ok(path, '浏览器下载应落盘')
  return { suggestedFilename: download.suggestedFilename(), bytes: await readFile(path) }
}

export async function readGenerationAndBudget(
  services: NarrationWebServices,
  taskId: string,
): Promise<{ generation: JmGenerationView; budget: BudgetSummary }> {
  const generation = await getGenerationViaApi(services, taskId)
  const budget = await readBudget(services, taskId)
  return { generation, budget }
}

export function seedArtifactForAttempt(services: NarrationWebServices, attempt: JmGenerationAttempt): void {
  seedGeneratedArtifact(services, attempt)
}
