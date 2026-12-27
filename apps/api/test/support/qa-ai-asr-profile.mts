import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './api-http-test-env.mts'
import { transcribe, transcriptionOf } from './jm-004-http-support.mts'
import { setupTranscriptionBase, type TranscriptionBase } from './jm-004-transcription-happy.mts'
import { apiContext } from './jm-010-generation-api-checks.mts'
import { isRecord } from './mp-005-simulator-shared.mts'
import type { SimParameterField } from './mp-005-simulator-types.mts'

type ProfileOptions = {
  label?: string
  provider?: 'mock' | 'bailian'
  capabilities?: string[]
}

type TranscriptionInput = {
  keywords?: string
  transcribeModel?: string
  modelParameters?: Record<string, string | number>
}

export function record(value: unknown) {
  if (!isRecord(value)) throw new TypeError('缺少转写请求或响应对象')
  return value
}

export async function startProfileTest(t: TestContext, label: string) {
  const env = await startApiHttpTestEnvironment({ batch: 'jm', label, models: true })
  t.after(() => env.stop())
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  return async (
    profileKey: string,
    parameters: Record<string, SimParameterField>,
    options: ProfileOptions = {},
  ) => {
    const base = await setupTranscriptionBase(
      apiContext(env),
      env.platform,
      simulator,
      options.label ?? profileKey,
    )
    const provider = options.provider ?? 'bailian'
    simulator.seedCredential(base.group.namespace, {
      alias: 'qa-asr',
      provider,
      mode: 'encrypted',
      secret: 'synthetic-asr',
    })
    simulator.seedProfile(base.group.namespace, {
      purpose: 'speech.transcribe',
      displayName: '合成语音转写',
      modelId: provider === 'mock' ? 'synthetic-asr' : 'qwen-audio-3.0-asr-flash',
      provider,
      credentialAlias: 'qa-asr',
      profileKey,
      capabilities: options.capabilities ?? ['speech.transcribe'],
      parameters,
    })
    return profileRequests(base, profileKey)
  }
}

function profileRequests(base: TranscriptionBase, profileKey: string) {
  const { requests } = base.simulator
  const start = requests.length
  const orders = () =>
    requests
      .slice(start)
      .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
  const submit = (input: TranscriptionInput) =>
    transcribe(base.ctx, base.group, base.project.id, base.task.id, { modelProfileKey: profileKey, ...input })
  return { base, profileKey, submit, orders }
}

type ProfileTest = ReturnType<typeof profileRequests>

export function singleOrder(profile: ProfileTest) {
  const orders = profile.orders()
  assert.equal(orders.length, 1)
  return record(orders[0]?.body)
}

export function assertInvalid(response: Awaited<ReturnType<typeof transcribe>>) {
  assert.equal(response.status, 400)
  assert.equal(record(response.body).code, 'JM_MODEL_PARAMETERS_INVALID')
}

export async function assertAcceptedParameters(
  profile: ProfileTest,
  input: TranscriptionInput,
  expected: Record<string, unknown>,
) {
  const posted = transcriptionOf(await profile.submit(input), 202)
  assert.deepEqual(record(singleOrder(profile).model).parameters, expected)
  assert.deepEqual(posted.parameters, expected)
  return posted
}

export function assertPostedModel(
  profile: ProfileTest,
  posted: ReturnType<typeof transcriptionOf>,
  expected: Record<string, unknown>,
) {
  assert.deepEqual(singleOrder(profile).model, {
    purpose: 'speech.transcribe',
    profileKey: profile.profileKey,
    parameters: expected,
  })
  assert.deepEqual(posted.parameters, expected)
}
