import { openingIdFor } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { activeDraft, draftOf } from './book-studio-http-assert.mts'
import {
  generateIdeas,
  requestStudio,
  selectIdea,
  studioDetailOf,
  updateStudioDraft,
  uploadStudioAudio,
  type StudioBookDetail,
  type StudioDraftView,
  type StudioExportView,
} from './book-studio-http-client.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { STUDIO_SCRIPT, syntheticSpeechWav } from './book-studio-fixture.mts'
import type { ApiResponse } from './identity-http-client.mts'

type CreationMode = 'smart' | 'random' | 'pick' | 'follow' | 'free'

type CreationModelView = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  configVersion: number
  capabilities: string[]
  available: boolean
  unavailableReason: string | null
  authorization: { state: string; authorized: boolean; expiresAt: string | null }
  billing?: CreationBillingView
}

type CreationBillingView = {
  status: 'priced' | 'blocked' | 'unmetered'
  taskKind: string
  operation: string
  model: string
  pricingRuleId: string | null
  pricingRuleVersion: number | null
  terms: {
    unit: string
    estimateAmount: number
    estimateAmountCny?: { currency: 'CNY'; amount: string } | null
    multiplierNumerator: number
    multiplierDenominator: number
  }[]
  description: string
  digest: string
}

export type CreationRunView = {
  id: string
  bookId: string
  draftId: string
  kind: 'single' | 'batch'
  mode: CreationMode
  status: 'awaiting-confirmation' | 'completed' | 'failed'
  batchId: string | null
  batchIndex: number | null
  request: Record<string, unknown>
  plan: Record<string, unknown>
  model: CreationModelView | null
  billing: CreationBillingView | null
  confirmation: Record<string, unknown> | null
  render: Record<string, unknown> | null
  styleId: string | null
  layoutOption: 0 | 1 | 2 | null
  sourceExportId: string | null
  draftExportId: string | null
  errorCode: string | null
  createdAt: string
  updatedAt: string
  version: number
}

export type CreationCatalogView = {
  bookId: string
  modes: { id: CreationMode; label: string; description: string }[]
  styles: { id: string; name: string; layout: 0 | 1 | 2; layoutName: string; tags: string[] }[]
  layoutCount: number
  maxStyles: number
  sources: Record<string, unknown>[]
  unavailableSources: Record<string, unknown>[]
  freeModels: CreationModelView[]
  defaultFreeProfileKey: string | null
  runs: CreationRunView[]
}

import type { CreationBatchView } from './book-studio-creation-batch-http-types.mts'

export type {
  CreationBatchItemView,
  CreationBatchStatusView,
  CreationBatchView,
} from './book-studio-creation-batch-http-types.mts'

type CreationExportMeta = {
  runId: string
  mode: CreationMode
  styleId: string
  styleName: string
  layout: 0 | 1 | 2
  layoutName: string
  reason: string
  seed: string
  brief?: string
  batchId?: string | null
  batchIndex?: number | null
  rhythm: { fraction: number; durationSeconds: number; kind: string }[]
  summary: {
    title: string
    styleId: string
    styleName: string
    layout: 0 | 1 | 2
    layoutName: string
    scenes: number
    frames: number
    duration: number
    fps: number
    sha256: string
  }
  source?: Record<string, unknown>
  free?: Record<string, unknown>
}

type CreationDraftView = Omit<StudioDraftView, 'exports'> & {
  exports: (StudioExportView & { creation?: CreationExportMeta })[]
}

export type CreationBookDetail = Omit<StudioBookDetail, 'drafts'> & {
  drafts: CreationDraftView[]
}

export function creationResponseBody(response: ApiResponse, status = 200): Record<string, unknown> {
  assert.equal(response.status, status, response.text)
  const body = response.body as Record<string, unknown>
  assert.equal(body.status, 'ok')
  return body
}

export function creationBookOf(response: ApiResponse, status = 200): CreationBookDetail {
  const body = creationResponseBody(response, status)
  return body.book as CreationBookDetail
}

export function creationRunOf(body: Record<string, unknown>): CreationRunView {
  return body.creation as CreationRunView
}

export async function fetchCreationCatalog(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  cookie?: string,
): Promise<CreationCatalogView> {
  const response = await requestStudio(ctx, group, bookId, {
    method: 'GET',
    suffix: '/creation',
    ...(cookie === undefined ? {} : { cookie }),
  })
  const body = creationResponseBody(response, 200)
  return body.creation as CreationCatalogView
}

type CreationRequestInput = {
  request: Record<string, unknown>
  cookie?: string
}

export async function planCreation(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  request: Record<string, unknown>,
): Promise<ApiResponse> {
  return planCreationFor(ctx, group, bookId, draftId, { request })
}

export async function planCreationFor(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: CreationRequestInput,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/creation/plan`,
    body: input.request,
    ...(input.cookie === undefined ? {} : { cookie: input.cookie }),
  })
}

export async function createCreation(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  request: Record<string, unknown>,
): Promise<ApiResponse> {
  return createCreationFor(ctx, group, bookId, draftId, { request })
}

export async function createCreationFor(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: CreationRequestInput,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/drafts/${draftId}/creation`,
    body: input.request,
    ...(input.cookie === undefined ? {} : { cookie: input.cookie }),
  })
}

export async function confirmCreation(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  runId: string,
  body: unknown,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/creation/runs/${runId}/confirm`,
    body,
  })
}

export async function pairBatch(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  body: unknown,
  cookie?: string,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: '/creation/batch/pair',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

export async function batchCreation(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  body: unknown,
  cookie?: string,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: '/creation/batch',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

export function seedFreeProfiles(harness: BookStudioApiHarness, namespace: string): void {
  const profiles: { profileKey: string; modelId: string }[] = [
    { profileKey: 'free-default', modelId: 'synthetic-book-free' },
    { profileKey: 'free-evil', modelId: 'synthetic-book-free-evil' },
    { profileKey: 'free-invalid', modelId: 'synthetic-book-free-invalid' },
  ]
  for (const profile of profiles) {
    seedLProfile(harness.simulator, namespace, {
      profileKey: profile.profileKey,
      modelId: profile.modelId,
      purpose: 'book.free',
      capabilities: ['book.free'],
      parameters: {},
    })
    harness.simulator.publish(namespace, profile.profileKey, {})
  }
}

export async function createFreePricingRule(
  ctx: FlowContext,
  group: SyntheticGroup,
  model = 'synthetic-book-free',
): Promise<{ id: string; version: number }> {
  const response = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage/pricing-rules`,
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: {
        entitlementId: openingIdFor(group.namespace),
        taskKind: 'book_free',
        operation: 'book.free',
        model,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount: 2400,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
          {
            unit: 'compute_ms',
            estimateAmount: 6000,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    },
  )
  assert.equal(response.status, 201, response.text)
  const body = response.body as { status: string; rule: { id: string; version: number } }
  return body.rule
}

export async function createDraftWithAudio(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  wav: Buffer | { bytes: Buffer; fileName: string } = syntheticSpeechWav(),
  script = STUDIO_SCRIPT,
): Promise<StudioDraftView> {
  const generated = studioDetailOf(await generateIdeas(ctx, group, bookId, { mode: 'local' }))
  assert.ok(generated.ideas.length >= 1)
  const selected = studioDetailOf(await selectIdea(ctx, group, bookId, generated.ideas[0]!.id))
  const draft = activeDraft(selected)
  const edited = studioDetailOf(
    await updateStudioDraft(ctx, group, bookId, draft.id, {
      revision: draft.revision,
      script,
      category: 'mixed',
    }),
  )
  const afterEdit = draftOf(edited, draft.id)
  const uploaded = studioDetailOf(
    await uploadStudioAudio(ctx, group, bookId, draft.id, {
      revision: afterEdit.revision,
      ...(Buffer.isBuffer(wav) ? { bytes: wav, fileName: 'cy012-speech.wav' } : wav),
      contentType: 'audio/wav',
    }),
  )
  return draftOf(uploaded, draft.id)
}

export function freshAudioBytes(marker = 1): Buffer {
  const bytes = Buffer.from(syntheticSpeechWav())
  bytes[bytes.length - 1] = (bytes[bytes.length - 1]! ^ marker) & 0xff
  return bytes
}

export function batchOf(body: Record<string, unknown>): CreationBatchView {
  assert.ok(typeof body.batch === 'object' && body.batch !== null, '响应应包含批次摘要')
  return body.batch as CreationBatchView
}

export async function getCreationBatch(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  batchId: string,
  cookie?: string,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'GET',
    suffix: `/creation/batches/${encodeURIComponent(batchId)}`,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

export async function retryCreationBatch(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  batchId: string,
  options: { body?: unknown; cookie?: string } = {},
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: `/creation/batches/${encodeURIComponent(batchId)}/retry`,
    body: options.body === undefined ? {} : options.body,
    ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
  })
}

export async function creationBatchStatus(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  cookie?: string,
): Promise<ApiResponse> {
  return requestStudio(ctx, group, bookId, {
    method: 'GET',
    suffix: '/creation/batch/status',
    ...(cookie === undefined ? {} : { cookie }),
  })
}
