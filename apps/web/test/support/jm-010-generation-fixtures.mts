import type { JmGenerationAttempt, JmGenerationView } from '../../lib/jm-generation-types.ts'

export function attemptOf(overrides: Partial<JmGenerationAttempt> = {}): JmGenerationAttempt {
  return {
    attemptId: 'jmg_attempt_one',
    segmentIndex: 1,
    mode: 'generate',
    status: 'succeeded',
    resolution: '720p',
    aspectRatio: '9:16',
    profileKey: 'video-generation',
    configVersion: 1,
    modelId: 'vendor-l-seedance-jm-generated-v1',
    durationSec: 5,
    prompt: '合成首段提示词',
    parameters: { prompt: '合成首段提示词', durationSec: 5 },
    references: [
      {
        role: 'reference',
        label: 'person',
        platformVersionId: 'av_person',
        digest: 'a'.repeat(64),
        mediaType: 'video/mp4',
      },
      {
        role: 'audio_reference',
        label: 'voice',
        platformVersionId: 'av_voice',
        digest: 'b'.repeat(64),
        mediaType: 'audio/mpeg',
      },
    ],
    continuity: null,
    invocationId: 'inv_one',
    providerRequestId: 'provider-1',
    idempotencyKey: 'web-gen:one',
    errorCode: null,
    errorMessage: null,
    stopRequested: false,
    versionId: 'jmv_one',
    versionNumber: 1,
    artifact: {
      platformVersionId: 'av_generated',
      digest: 'c'.repeat(64),
      mediaType: 'video/mp4',
      byteSize: 76844,
      width: 720,
      height: 1280,
      durationMs: 2400,
    },
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:01.000Z',
    completedAt: '2026-12-25T00:00:01.000Z',
    ...overrides,
  }
}

export function generationOf(attempts: JmGenerationAttempt[] = []): JmGenerationView {
  return {
    taskId: 'jmt_one',
    taskVersion: 4,
    stopped: false,
    stoppedAt: null,
    stopReason: null,
    activeAttemptId: null,
    attempts,
  }
}

export function generationResponse(idempotencyKey: string): Response {
  const attempt = attemptOf({ idempotencyKey })
  return Response.json({
    status: 'ok',
    replayed: false,
    generation: generationOf([attempt]),
    attempt,
  })
}

export function requestBodyOf(args: Parameters<typeof fetch>): Record<string, unknown> {
  const raw = args[1]?.body
  return typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : {}
}
