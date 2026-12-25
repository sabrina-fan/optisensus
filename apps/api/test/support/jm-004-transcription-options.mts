import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { assertJmError, getTask, taskOf } from './jm-http-flow.mts'
import { readTranscription, transcribe } from './jm-004-http-support.mts'
import { setupTranscriptionBase } from './jm-004-transcription-happy.mts'
import type { PermissionContext } from './permissions-http-flow.mts'

type InvalidCase = {
  body: Record<string, unknown>
  status: number
  code: string
}

const INVALID_CASES: readonly InvalidCase[] = [
  { body: {}, status: 409, code: 'JM_MODEL_REQUIRED' },
  { body: { modelProfileKey: 'speech-missing' }, status: 404, code: 'JM_MODEL_NOT_FOUND' },
  { body: { modelProfileKey: 'speech-draft' }, status: 404, code: 'JM_MODEL_NOT_FOUND' },
  { body: { modelProfileKey: 'speech-revoked' }, status: 403, code: 'JM_AUTHORIZATION_REVOKED' },
  { body: { modelProfileKey: 'speech-disabled' }, status: 403, code: 'JM_MODEL_DISABLED' },
  { body: { modelProfileKey: 'speech-expired' }, status: 403, code: 'JM_AUTHORIZATION_EXPIRED' },
  {
    body: { modelProfileKey: 'speech-primary', transcribeModel: 'large' },
    status: 400,
    code: 'JM_TRANSCRIPTION_OPTIONS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', keywords: '甲'.repeat(601) },
    status: 400,
    code: 'JM_TRANSCRIPTION_OPTIONS_INVALID',
  },
  {
    body: {
      modelProfileKey: 'speech-primary',
      keywords: Array.from({ length: 61 }, (_, index) => `词${index}`).join(','),
    },
    status: 400,
    code: 'JM_TRANSCRIPTION_OPTIONS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', keywords: '合成\u0007词' },
    status: 400,
    code: 'JM_TRANSCRIPTION_OPTIONS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', modelParameters: { unknown: 1 } },
    status: 400,
    code: 'JM_MODEL_PARAMETERS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', modelParameters: [] },
    status: 400,
    code: 'JM_MODEL_PARAMETERS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', ownerNamespace: 'ns-forged' },
    status: 400,
    code: 'INVALID_JM_INPUT',
  },
]

function speechRequestCount(simulator: Mp005Simulator): number {
  return simulator.requests.filter((entry) => entry.path.startsWith('/v1/speech/')).length
}

export async function runTranscriptionOptionsScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const base = await setupTranscriptionBase(ctx, platform, simulator, 'jm-transcription-options')
  simulator.setSpeechScenario(undefined)
  const before = speechRequestCount(simulator)
  for (const entry of INVALID_CASES) {
    const response = await transcribe(ctx, base.group, base.project.id, base.task.id, entry.body)
    assertJmError(response, base.group, entry.status, entry.code)
  }
  assert.equal(speechRequestCount(simulator), before)
  const state = await readTranscription(ctx, base.group, base.project.id, base.task.id)
  assert.equal(state.transcription, null)
  const task = taskOf(await getTask(ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.version, base.task.version)
  assert.equal(task.script, base.task.script)
  const boundary = await transcribe(ctx, base.group, base.project.id, base.task.id, {
    modelProfileKey: 'speech-primary',
    transcribeModel: 'small',
    keywords: Array.from({ length: 60 }, (_, index) => `词${index}`).join(','),
    modelParameters: { language: 'zh' },
  })
  const posted = boundary.body as { transcription?: { keywords?: string } }
  assert.equal(boundary.status, 202, boundary.text)
  assert.ok(posted.transcription?.keywords?.split('，').length === 60)
  simulator.setSpeechScenario(undefined)
}
