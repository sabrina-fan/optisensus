import assert from 'node:assert/strict'
import { buildFrameJobBody, FRAME_MAPPING, FRAME_REQUEST_POINT } from '../../lib/frame-jobs-model.ts'
import { parseFrameJob } from '../../lib/frame-jobs-parser.ts'
import type { FrameJobEvent, FrameJobView } from '../../lib/frame-jobs-types.ts'

function intentContextFixture(): Record<string, unknown> {
  return {
    projectRevision: 1,
    playerVersion: {
      versionId: 'cfr-a-v1',
      fileName: 'cfr-a-sample.webm',
      kind: 'sample',
      marker: 'CFR-A-SAMPLE-V1',
    },
    mapping: FRAME_MAPPING,
    requestPoint: FRAME_REQUEST_POINT,
    attachmentsBefore: 2,
    attachmentCount: 3,
  }
}

function sourceFixture(): Record<string, unknown> {
  return {
    assetId: 'asset-cfr-a-v1',
    versionId: 'cfr-a-v1',
    sha256: 'b'.repeat(64),
    byteSize: 524_288,
    objectVersion: 'source-cfr-a-v1',
    authorizationState: 'active',
    authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
    width: 1920,
    height: 1080,
  }
}

function budgetFixture(): Record<string, unknown> {
  return {
    reservations: [
      {
        reservationId: 'res_1',
        model: 'frame-model-v1',
        unit: 'provider_fee_micros',
        status: 'reserved',
        estimatedAmount: 300,
        measuredQuantity: null,
        settledAmount: 0,
        reversedAmount: 0,
        releaseReason: null,
        executionId: null,
        usageId: null,
      },
    ],
  }
}

function reconciliationFixture(): Record<string, unknown> {
  return {
    businessTask: 'recorded',
    businessAttempts: 1,
    platformExecution: 'recorded',
    platformAttempts: 'unknown',
    attachments: { before: 2, attached: 1, total: 3, limit: 3 },
    registration: 'unknown',
    settlement: 'reserved',
  }
}

function baseFixture(): Record<string, unknown> {
  return {
    jobId: 'tsk_0123456789abcdef',
    intentKey: 'cy-frame-test-1',
    taskKind: 'clip_frame',
    operation: 'media.frame',
    status: 'accepted',
    progress: 0,
    executionId: 'exe_test_1',
    executionStatus: 'queued',
    usageId: 'use_test_1',
    output: null,
    error: null,
    cancelRequested: false,
    cancelState: null,
    intentContext: intentContextFixture(),
    source: sourceFixture(),
    selection: { strategy: 'timestamp', point: FRAME_REQUEST_POINT },
    outputPolicy: buildFrameJobBody({
      intentKey: 'body-only',
      projectRevision: 1,
      versionKey: 'v1',
      authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
      attachmentsBefore: 0,
    }).output,
    writePolicy: { contentType: 'image/jpeg', maxBytes: 8_388_608 },
    retryPolicy: { maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 1000, retryOn: [] },
    attempts: 1,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:01.000Z',
    terminalAt: null,
    outbox: [
      {
        operation: 'submit',
        status: 'done',
        attempts: 1,
        nextAttemptAt: null,
        lastErrorCode: null,
      },
    ],
    budget: budgetFixture(),
    reconciliation: reconciliationFixture(),
  }
}

export function jobFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...baseFixture(), ...overrides }
}

export function jobOf(overrides: Record<string, unknown> = {}): FrameJobView {
  const parsed = parseFrameJob(jobFixture(overrides))
  assert.ok(parsed, '测试夹具应能解析')
  return parsed
}

export function eventOf(seq: number, type: string, payload: Record<string, unknown> = {}): FrameJobEvent {
  return {
    seq,
    type,
    payload,
    createdAt: `2026-12-24T08:00:${String(seq).padStart(2, '0')}.000Z`,
  }
}
