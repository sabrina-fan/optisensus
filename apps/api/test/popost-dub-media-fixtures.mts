import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
import { isRecord } from '../src/mp-005-contract-base.ts'
import { digestOf } from '../src/popost/canonical.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import type { VoicePlanInput } from '../src/popost/voice-plan.ts'
import { sha256Hex } from '../src/popost/canonical.ts'

const timestamp = '2026-01-01T00:00:00Z'
const unexpected = (): never => assert.fail('unexpected gateway call')

type Samples = Map<string, Buffer>
type SpeechPort = Pick<VoicePlanInput['speech'], 'dubGateway' | 'synthesize'>
export async function makeSamples(workDir: string, ctx: VoicePlanInput['ctx']) {
  const samples = new Map<string, Buffer>()
  for (const [id, hz] of [
    ['source', 400],
    ['record', 800],
    ['background', 1200],
  ] as const) {
    const path = join(workDir, id + '.wav')
    execFileSync(
      ctx.deps.ffmpegPath,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${hz}:sample_rate=48000:duration=6`,
        '-af',
        'pan=stereo|c0=c0|c1=c0',
        '-ac',
        '2',
        path,
      ],
      { timeout: 8000 },
    )
    samples.set(id, await readFile(path))
  }
  return samples
}

function samplePlatform(samples: Samples) {
  const downloadInput = async (_: unknown, versionId: string) => {
    const bytes = samples.get(versionId)!
    return {
      bytes,
      version: {
        versionId,
        fileName: versionId,
        retentionClass: 'test',
        createdAt: timestamp,
        graceUntil: '2026-01-02T00:00:00Z',
        retentionUntil: '2026-01-03T00:00:00Z',
        status: 'ready',
        contentType: 'audio/wav',
        byteSize: bytes.length,
        sha256: sha256Hex(bytes),
      },
    }
  }
  const platform: Pick<VoicePlanInput['platform'], 'downloadInput'> = { downloadInput }
  return platform
}

function mediaToolOutput(tool: Record<string, unknown>, samples: Samples) {
  const roles: [string, string][] =
    tool.scene === 'Audio' || tool.scene === 'Music'
      ? [
          ['voice', 'record'],
          ['background', 'background'],
        ]
      : [
          ['sfx', 'sfx'],
          ['voice', 'original'],
          ['music', 'background'],
        ]
  return {
    kind: tool.kind,
    sample: tool.sample,
    durationMs: 6000,
    ...(tool.scene
      ? {
          scene: tool.scene,
          tracks: roles.map(([role, id]) => ({
            role,
            artifact: {
              platformVersionId: id,
              digest: sha256Hex(samples.get(id)!),
              mediaType: 'audio/wav',
              byteSize: samples.get(id)!.length,
            },
          })),
        }
      : {
          precisionMs: 10,
          segments: [
            { startMs: 100, endMs: 1630 },
            { startMs: 3110, endMs: 4700 },
          ],
        }),
  }
}

function mediaModel(samples: Samples): ModelGatewayApi {
  return {
    getInvocation: unexpected,
    cancelInvocation: unexpected,
    getUsageDetail: unexpected,
    listCapabilities: async (_, { purpose = 'missing' }) => [
      {
        purpose,
        displayName: purpose,
        capabilities: [purpose],
        parameters: {},
        rateLimit: null,
        unavailableReason: null,
        profileKey: purpose === 'speech.vad' ? 'vad' : 'sep',
        provider: 'volcengine-mediakit',
        modelId: 'm',
        configVersion: 1,
        available: true,
        authorization: { state: 'active', authorized: true, expiresAt: null },
      },
    ],
    lookupInvocation: async () => {
      throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND' })
    },
    submitInvocation: async (_, request) => {
      const tool = request.input.mediaTool
      assert.ok(isRecord(tool))
      const output = mediaToolOutput(tool, samples)
      return {
        replayed: false,
        invocation: {
          ...request,
          usageId: null,
          credentialAlias: 'test',
          providerRequestId: null,
          error: null,
          usage: null,
          stream: null,
          createdAt: timestamp,
          updatedAt: timestamp,
          completedAt: timestamp,
          inputDigest: digestOf(request.input),
          provider: 'volcengine-mediakit',
          modelId: 'm',
          configVersion: 1,
          status: 'succeeded',
          cancelRequested: false,
          invocationId: 'test',
          output,
        },
      }
    },
  }
}

export function voiceFixture(workDir: string, ctx: VoicePlanInput['ctx'], samples: Samples) {
  const model = mediaModel(samples)
  const platform = samplePlatform(samples)
  const settings: NonNullable<VoicePlanInput['spec']['dub']> = {
    mode: 'compatible',
    align: false,
    scene: 'Audio',
    vadProfile: 'vad',
    separationProfile: 'sep',
    sourceVersionId: 'source',
    volume: 80,
  }
  const speechPort: SpeechPort = {
    dubGateway: () => ({ model, trace: 't' }),
    synthesize: unexpected,
  }
  const input: VoicePlanInput = {
    caller: { ownerNamespace: 'n', actorId: 'u' },
    orders: { find: unexpected, save: unexpected },
    snapshotDigest: 'a'.repeat(64),
    ctx,
    workDir,
    assetsDir: workDir,
    scope: {
      userId: 'u',
      ownerNamespace: 'n',
      workspaceId: 'w',
      projectId: 'p',
      workbench: 'ic',
      role: 'member',
      canWrite: true,
    },
    // The planner only calls these checked ports on the injected service instances.
    platform: platform as VoicePlanInput['platform'],
    speech: speechPort as VoicePlanInput['speech'],
    spec: {
      format: 'video',
      width: 160,
      height: 90,
      fps: 30,
      dub: settings,
      style: 'signal',
      fontFamily: 'demo',
      script: null,
      voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
      scenes: [
        {
          seconds: 6,
          audioVersionId: 'record',
          heading: '',
          body: '',
          narration: null,
          visualVersionId: null,
        },
      ],
    },
  }
  return { input, settings, speechPort }
}

export function enableNarration(
  { input, settings, speechPort }: ReturnType<typeof voiceFixture>,
  samples: Samples,
) {
  settings.mode = 'compatible'
  settings.volume = 0
  settings.align = true
  const voice = input.spec.voice
  Object.assign(voice, { enabled: true, voice: 'demo', profileKey: 'demo' })
  input.spec.scenes = [
    {
      seconds: 6,
      audioVersionId: null,
      narration: '合成测试',
      heading: '',
      body: '',
      visualVersionId: null,
    },
  ]
  const speech = samples.get('record')!
  speechPort.synthesize = async ({ profileKey, voice, text, parameters }) => ({
    synthesisId: 'demo',
    usageId: null,
    status: 'succeeded',
    purpose: 'speech.synthesize',
    profileKey,
    voice,
    text,
    parameters,
    rate: 1,
    modelInvocationId: null,
    metering: { characters: text.length, providerCharacters: null },
    error: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    audio: {
      format: 'wav',
      contentType: 'audio/wav',
      sampleRate: 48000,
      channels: 2,
      codec: 'pcm_s16le',
      versionId: 'record',
      sha256: sha256Hex(speech),
      byteSize: speech.length,
      durationPts: 288000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 48000,
    },
  })
}
