import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { SimParameterField } from './mp-005-simulator-types.mts'
import { seedCredential } from './mp-005-test-support.mts'

export type ModelSseEvent = { event: string; data: Record<string, unknown> }

export function parseModelSse(text: string): ModelSseEvent[] {
  const frames = text
    .split('\n\n')
    .map((frame) => frame.trim())
    .filter((frame) => frame.length > 0)
  return frames.map((frame) => {
    let event = ''
    const data: string[] = []
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7)
      if (line.startsWith('data: ')) data.push(line.slice(6))
    }
    assert.ok(event.length > 0, `SSE 帧缺少事件名: ${frame}`)
    const parsed: unknown = JSON.parse(data.join('\n'))
    assert.ok(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
    return { event, data: parsed as Record<string, unknown> }
  })
}

export type LProfileSeed = {
  readonly profileKey: string
  readonly modelId: string
  readonly purpose?: string
  readonly provider?: string
  readonly credentialAlias?: string
  readonly capabilities?: string[]
  readonly parameters?: Record<string, SimParameterField>
}

export function seedLProfile(simulator: Mp005Simulator, ns: string, input: LProfileSeed): void {
  const purpose = input.purpose ?? 'text.generate'
  const provider = input.provider ?? 'http'
  const credentialAlias = input.credentialAlias ?? 'vendor-l'
  seedCredential(simulator, ns, credentialAlias, provider, 'encrypted')
  simulator.seedProfile(ns, {
    purpose,
    profileKey: input.profileKey,
    displayName: `合成模型 ${input.profileKey}`,
    modelId: input.modelId,
    provider,
    credentialAlias,
    capabilities: input.capabilities ?? [purpose],
    parameters:
      input.parameters ??
      (purpose === 'vision.ocr'
        ? { language: { type: 'string', default: 'zh' } }
        : purpose === 'vision.depth'
          ? {
              depthRangeStartFrame: { type: 'integer', min: 0, max: 5399 },
              depthRangeEndFrame: { type: 'integer', min: 0, max: 5400 },
            }
          : { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } }),
  })
}

function depthSeeds(): LProfileSeed[] {
  return [
    { profileKey: 'depth-default', modelId: 'vendor-l-depth-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-text', modelId: 'vendor-l-depth-text-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-missing', modelId: 'vendor-l-depth-missing-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-gap', modelId: 'vendor-l-depth-gap-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-order', modelId: 'vendor-l-depth-order-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-values', modelId: 'vendor-l-depth-values-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-flat', modelId: 'vendor-l-depth-flat-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-dims', modelId: 'vendor-l-depth-dims-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-unordered', modelId: 'vendor-l-depth-unordered-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-track', modelId: 'vendor-l-depth-track-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-track-async', modelId: 'vendor-l-depth-track-async-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-track-seam-dims',
      modelId: 'vendor-l-depth-track-seam-dims-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-track-seam-missing',
      modelId: 'vendor-l-depth-track-seam-missing-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-missing-async',
      modelId: 'vendor-l-depth-missing-async-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-unordered-async',
      modelId: 'vendor-l-depth-unordered-async-v1',
      purpose: 'vision.depth',
    },
    { profileKey: 'depth-flat-async', modelId: 'vendor-l-depth-flat-async-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-track-seam-missing-async',
      modelId: 'vendor-l-depth-track-seam-missing-async-v1',
      purpose: 'vision.depth',
    },
    { profileKey: 'depth-async', modelId: 'vendor-l-depth-async-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-async-text', modelId: 'vendor-l-depth-async-text-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-nocancel',
      modelId: 'vendor-l-depth-no-cancel-async-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-bailian',
      modelId: 'vendor-l-depth-bailian-v1',
      purpose: 'vision.depth',
      provider: 'bailian',
      credentialAlias: 'vendor-depth-bailian',
      capabilities: ['vision.depth', 'depth.frame-sequence'],
    },
  ]
}

export function seedLProfiles(simulator: Mp005Simulator, ns: string): void {
  const profiles: LProfileSeed[] = [
    { profileKey: 'stream-basic', modelId: 'vendor-l-stream-v1' },
    { profileKey: 'stream-interrupt', modelId: 'vendor-l-stream-interrupt-v1' },
    { profileKey: 'structured-basic', modelId: 'vendor-l-structured-v1' },
    { profileKey: 'structured-json', modelId: 'vendor-l-structured-json-v1' },
    { profileKey: 'structured-invalid', modelId: 'vendor-l-structured-invalid-v1' },
    { profileKey: 'structured-badjson', modelId: 'vendor-l-structured-badjson-v1' },
    { profileKey: 'tools-basic', modelId: 'vendor-l-tools-v1' },
    { profileKey: 'tools-invalid', modelId: 'vendor-l-tools-invalid-v1' },
    { profileKey: 'tools-undeclared', modelId: 'vendor-l-tools-undeclared-v1' },
    { profileKey: 'tools-badjson', modelId: 'vendor-l-tools-badjson-v1' },
    {
      profileKey: 'ocr-default',
      modelId: 'vendor-l-ocr-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-blank',
      modelId: 'vendor-l-blank-frame-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-missing',
      modelId: 'vendor-l-ocr-missing-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-badbox',
      modelId: 'vendor-l-ocr-badbox-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-mismatch',
      modelId: 'vendor-l-ocr-mismatch-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    ...depthSeeds(),
  ]
  for (const profile of profiles) seedLProfile(simulator, ns, profile)
}
