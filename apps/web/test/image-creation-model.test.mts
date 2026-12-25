import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildImageGenerationBody,
  formatFeeMicros,
  imageGenerationProfiles,
  parseImageCount,
  validateImageCreation,
} from '../lib/image-creation-model.ts'
import {
  parseImageAssetsEnvelope,
  parseImageGenerationEnvelope,
  parseImageProjectsEnvelope,
} from '../lib/image-creation-parse.ts'
import { parseImageCreationStoredState } from '../lib/image-creation-stored-parse.ts'
import type {
  ImageCreationAsset,
  ImageCreationDraft,
  ImageCreationRequest,
  ImageCreationTask,
} from '../lib/image-creation-types.ts'
import type { ModelCapability } from '../lib/model-settings-types.ts'

const PROMPT_FIELD = { type: 'string' as const, required: true, minLength: 1, maxLength: 20 }

function capability(overrides: Partial<ModelCapability> = {}): ModelCapability {
  return {
    profileKey: 'ic-image',
    purpose: 'media.generate',
    displayName: '合成生图模型',
    provider: 'http',
    modelId: 'vendor-l-image-v1',
    capabilities: ['generation.image'],
    configVersion: 1,
    parameters: { prompt: PROMPT_FIELD },
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    ...overrides,
  }
}

const ASSET_A: ImageCreationAsset = {
  id: 'ast_ref_a',
  name: '合成参考甲',
  versionId: 'av_ref_a',
  contentType: 'image/png',
  byteSize: 120,
  digest: 'a'.repeat(64),
}
const ASSET_B: ImageCreationAsset = {
  id: 'ast_ref_b',
  name: '合成参考乙',
  versionId: 'av_ref_b',
  contentType: 'image/jpeg',
  byteSize: 240,
  digest: 'b'.repeat(64),
}

function validDraft(overrides: Partial<ImageCreationDraft> = {}): ImageCreationDraft {
  return {
    prompt: '  合成晨雾山谷  ',
    profileKey: 'ic-image',
    aspectRatio: '16:9',
    countInput: '2',
    references: [
      {
        assetId: ASSET_A.id,
        versionId: ASSET_A.versionId,
        name: ASSET_A.name,
        contentType: ASSET_A.contentType,
      },
    ],
    ...overrides,
  }
}

function invocation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    invocationId: 'inv_ic_1',
    status: 'succeeded',
    purpose: 'media.generate',
    profileKey: 'ic-image',
    configVersion: 1,
    provider: 'http',
    modelId: 'vendor-l-image-v1',
    credentialAlias: 'vendor-l',
    parameters: { prompt: '合成晨雾山谷' },
    inputDigest: 'c'.repeat(64),
    providerRequestId: 'req_ic_1',
    cancelRequested: false,
    output: null,
    error: null,
    usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70, providerFeeMicros: 80 },
    createdAt: '2026-12-24T01:00:00.000Z',
    updatedAt: '2026-12-24T01:00:01.000Z',
    completedAt: '2026-12-24T01:00:01.000Z',
    ...overrides,
  }
}

function artifacts(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    index,
    platformVersionId: `av_gen_${index}`,
    digest: `${index + 1}`.repeat(64),
    mediaType: 'image/png',
    byteSize: 500 + index,
    width: 1024,
    height: 576,
  }))
}

function registeredOf(list: ReturnType<typeof artifacts>) {
  return list.map((artifact) => ({
    index: artifact.index,
    assetId: `ast_gen_${artifact.index}`,
    assetName: `生成图片 ${artifact.index + 1}`,
    version: {
      versionId: artifact.platformVersionId,
      sha256: artifact.digest,
      byteSize: artifact.byteSize,
      contentType: artifact.mediaType,
      fileName: `generated-${artifact.platformVersionId}.png`,
      versionNumber: 1,
      createdAt: '2026-12-24T01:00:02.000Z',
    },
  }))
}

function generationEnvelope(count = 2) {
  const items = artifacts(count)
  return {
    status: 'ok',
    replayed: false,
    invocation: invocation({ output: { kind: 'image', artifacts: items } }),
    generation: { kind: 'image', artifacts: items },
    registered: registeredOf(items),
  }
}

test('数量解析严格接受 1 到 10 的整数并拒绝越界与小数', () => {
  assert.equal(parseImageCount('1'), 1)
  assert.equal(parseImageCount('10'), 10)
  assert.equal(parseImageCount(' 3 '), 3)
  for (const invalid of ['', '0', '11', '1.5', '01', '-1', 'abc', '100']) {
    assert.equal(parseImageCount(invalid), undefined, invalid)
  }
})

test('表单预检生成统一模型请求体并拦截非法数量、缺失提示词与无效比例', () => {
  const assets = [ASSET_A, ASSET_B]
  const profiles = [
    capability(),
    capability({ profileKey: 'video-only', capabilities: ['generation.video'] }),
  ]
  assert.deepEqual(
    imageGenerationProfiles(profiles).map((item) => item.profileKey),
    ['ic-image'],
  )
  const valid = validateImageCreation(validDraft(), profiles, assets)
  assert.equal(valid.ok, true)
  if (!valid.ok) return
  assert.deepEqual(valid.request, {
    prompt: '合成晨雾山谷',
    profileKey: 'ic-image',
    aspectRatio: '16:9',
    count: 2,
    references: validDraft().references,
  })
  assert.deepEqual(buildImageGenerationBody(valid.request, 'idem-1'), {
    purpose: 'media.generate',
    profileKey: 'ic-image',
    idempotencyKey: 'idem-1',
    parameters: { prompt: '合成晨雾山谷' },
    kind: 'image',
    references: [{ role: 'reference', assetId: 'ast_ref_a', versionId: 'av_ref_a' }],
    aspectRatio: '16:9',
    count: 2,
  })
  const invalidCases: [Partial<ImageCreationDraft>, string][] = [
    [{ countInput: '0' }, 'IMAGE_INVALID_COUNT'],
    [{ countInput: '11' }, 'IMAGE_INVALID_COUNT'],
    [{ countInput: '1.5' }, 'IMAGE_INVALID_COUNT'],
    [{ prompt: '   ' }, 'IMAGE_PROMPT_REQUIRED'],
    [{ prompt: '这是一个明显超过二十个字符上限的提示词内容用于校验' }, 'IMAGE_PROMPT_INVALID'],
    [{ aspectRatio: '0:1' }, 'IMAGE_INVALID_RATIO'],
    [{ profileKey: 'missing' }, 'IMAGE_MODEL_UNAVAILABLE'],
  ]
  for (const [patch, code] of invalidCases) {
    const result = validateImageCreation(validDraft(patch), profiles, assets)
    assert.equal(result.ok, false, code)
    if (!result.ok) assert.equal(result.error.code, code)
  }
})

test('表单预检拦截未声明 prompt 的模型、不可用模型与无权参考图', () => {
  const assets = [ASSET_A, ASSET_B]
  const profiles = [capability()]
  const noSchema = validateImageCreation(validDraft(), [capability({ parameters: {} })], assets)
  assert.equal(noSchema.ok, false)
  if (!noSchema.ok) assert.equal(noSchema.error.code, 'IMAGE_MODEL_PROMPT_UNSUPPORTED')
  const unavailable = validateImageCreation(
    validDraft(),
    [capability({ available: false, unavailableReason: 'MODEL_AUTHORIZATION_REVOKED' })],
    assets,
  )
  assert.equal(unavailable.ok, false)
  if (!unavailable.ok) assert.equal(unavailable.error.code, 'IMAGE_MODEL_UNAVAILABLE')
  const wrongVersion = validateImageCreation(
    validDraft({ references: [{ ...validDraft().references[0]!, versionId: 'av_other' }] }),
    profiles,
    assets,
  )
  assert.equal(wrongVersion.ok, false)
  if (!wrongVersion.ok) assert.equal(wrongVersion.error.code, 'IMAGE_UNAUTHORIZED_REFERENCE')
  const foreign = validateImageCreation(
    validDraft({ references: [{ ...validDraft().references[0]!, assetId: 'ast_foreign' }] }),
    profiles,
    assets,
  )
  assert.equal(foreign.ok, false)
  if (!foreign.ok) assert.equal(foreign.error.code, 'IMAGE_UNAUTHORIZED_REFERENCE')
  const videoAsset = { ...ASSET_A, contentType: 'video/mp4' }
  const videoRef = validateImageCreation(validDraft(), profiles, [videoAsset])
  assert.equal(videoRef.ok, false)
  if (!videoRef.ok) assert.equal(videoRef.error.code, 'IMAGE_REFERENCE_TYPE_INVALID')
  const tooMany = Array.from({ length: 9 }, () => ({ ...validDraft().references[0]! }))
  const tooManyResult = validateImageCreation(validDraft({ references: tooMany }), profiles, assets)
  assert.equal(tooManyResult.ok, false)
  if (!tooManyResult.ok) assert.equal(tooManyResult.error.code, 'IMAGE_TOO_MANY_REFERENCES')
})

test('生成响应严格核对实际张数、类型、摘要与归档登记', () => {
  const parsed = parseImageGenerationEnvelope(generationEnvelope(2), 2)
  assert.ok(parsed)
  assert.equal(parsed.invocation.status, 'succeeded')
  assert.equal(parsed.generation?.artifacts.length, 2)
  assert.equal(parsed.registered.length, 2)
  assert.equal(parsed.registered[1]?.assetName, '生成图片 2')
  assert.equal(parsed.invocation.usage?.providerFeeMicros, 80)

  assert.equal(parseImageGenerationEnvelope(generationEnvelope(1), 2), undefined)
  assert.equal(parseImageGenerationEnvelope(generationEnvelope(3), 2), undefined)
  const missingRegistration = generationEnvelope(2)
  missingRegistration.registered = missingRegistration.registered.slice(0, 1)
  assert.equal(parseImageGenerationEnvelope(missingRegistration, 2), undefined)
  const wrongKind = generationEnvelope(2)
  wrongKind.generation.kind = 'video'
  assert.equal(parseImageGenerationEnvelope(wrongKind, 2), undefined)
  const wrongMedia = artifacts(2)
  wrongMedia[1]!.mediaType = 'text/plain'
  assert.equal(
    parseImageGenerationEnvelope(
      { ...generationEnvelope(2), generation: { kind: 'image', artifacts: wrongMedia } },
      2,
    ),
    undefined,
  )
  const badDigest = generationEnvelope(2)
  const second = badDigest.registered[1]!
  second.version.sha256 = 'f'.repeat(64)
  assert.equal(parseImageGenerationEnvelope(badDigest, 2), undefined)
  const gap = artifacts(2)
  gap[1]!.index = 3
  assert.equal(
    parseImageGenerationEnvelope(
      { ...generationEnvelope(2), generation: { kind: 'image', artifacts: gap } },
      2,
    ),
    undefined,
  )

  const pending = parseImageGenerationEnvelope(
    {
      status: 'ok',
      replayed: false,
      invocation: invocation({ status: 'pending', output: null, usage: null, completedAt: null }),
      generation: null,
      registered: [],
    },
    2,
  )
  assert.equal(pending?.invocation.status, 'pending')
  assert.equal(pending?.generation, null)
  assert.equal(parseImageGenerationEnvelope(generationEnvelope(2), 2, 'collect'), undefined)
  const collectEnvelope = generationEnvelope(2) as Record<string, unknown>
  delete collectEnvelope.replayed
  const collected = parseImageGenerationEnvelope(collectEnvelope, 2, 'collect')
  assert.ok(collected)
  assert.equal(collected.replayed, false)
  assert.equal(collected.registered.length, 2)
})

test('项目、素材与本地状态解析保留可用范围并拒绝畸形数据', () => {
  const projects = parseImageProjectsEnvelope({
    status: 'ok',
    canWrite: true,
    projects: [{ id: 'prj_1', name: '合成项目', updatedAt: '2026-12-24T00:00:00.000Z', canWrite: true }],
  })
  assert.deepEqual(projects, [
    { id: 'prj_1', name: '合成项目', updatedAt: '2026-12-24T00:00:00.000Z', canWrite: true },
  ])
  assert.equal(parseImageProjectsEnvelope({ status: 'ok' }), undefined)

  const assets = parseImageAssetsEnvelope({
    status: 'ok',
    assets: [
      {
        id: ASSET_A.id,
        name: ASSET_A.name,
        category: 'image',
        status: 'active',
        currentVersion: {
          versionId: ASSET_A.versionId,
          contentType: ASSET_A.contentType,
          byteSize: ASSET_A.byteSize,
          sha256: ASSET_A.digest,
        },
      },
      { id: 'ast_video', name: '视频', category: 'video', status: 'active', currentVersion: {} },
      { id: 'ast_deleted', name: '已删', category: 'image', status: 'deleted', currentVersion: {} },
    ],
  })
  assert.deepEqual(assets, [ASSET_A])
})

test('本地历史保留完整请求、归档与用量，畸形状态忽略', () => {
  const snapshot: ImageCreationRequest = {
    prompt: '合成晨雾山谷',
    profileKey: 'ic-image',
    aspectRatio: '16:9',
    count: 2,
    references: validDraft().references,
  }
  const task: ImageCreationTask = {
    id: 'local-1',
    idempotencyKey: 'idem-1',
    status: 'succeeded',
    createdAt: '2026-12-24T01:00:00.000Z',
    updatedAt: '2026-12-24T01:00:02.000Z',
    snapshot,
    invocationId: 'inv_ic_1',
    invocation: invocation() as unknown as NonNullable<ImageCreationTask['invocation']>,
    generation: { kind: 'image', artifacts: artifacts(2) },
    registered: registeredOf(artifacts(2)).map((item) => ({
      index: item.index,
      assetId: item.assetId,
      assetName: item.assetName,
      versionId: item.version.versionId,
      digest: item.version.sha256,
      byteSize: item.version.byteSize,
      contentType: item.version.contentType,
      versionNumber: item.version.versionNumber,
    })),
    usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70, providerFeeMicros: 80 },
    replayed: false,
  }
  const raw = JSON.stringify({ version: 1, draft: validDraft(), tasks: [task] })
  const parsed = parseImageCreationStoredState(raw)
  assert.ok(parsed)
  assert.equal(parsed.version, 1)
  assert.equal(parsed.draft.countInput, '2')
  assert.equal(parsed.tasks.length, 1)
  assert.equal(parsed.tasks[0]?.registered?.length, 2)
  assert.equal(parsed.tasks[0]?.usage?.totalTokens, 70)
  assert.equal(parseImageCreationStoredState('{broken'), undefined)
  assert.equal(parseImageCreationStoredState(JSON.stringify({ version: 2 })), undefined)
  assert.equal(
    parseImageCreationStoredState(
      JSON.stringify({ version: 1, draft: validDraft(), tasks: [{ id: 'broken' }] }),
    ),
    undefined,
  )
  assert.equal(formatFeeMicros(80), '0.00 积分')
})

test('三字段用量可解析并保留 token，不伪造服务费', () => {
  const parsed = parseImageGenerationEnvelope(
    {
      ...generationEnvelope(1),
      invocation: invocation({
        output: { kind: 'image', artifacts: artifacts(1) },
        usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70 },
      }),
    },
    1,
  )
  assert.ok(parsed)
  assert.deepEqual(parsed.invocation.usage, { inputTokens: 50, outputTokens: 20, totalTokens: 70 })
  assert.equal(parsed.invocation.usage !== null && 'providerFeeMicros' in parsed.invocation.usage, false)

  const stored = parseImageCreationStoredState(
    JSON.stringify({
      version: 1,
      draft: validDraft(),
      tasks: [
        {
          id: 'local-three-field',
          idempotencyKey: 'idem-three-field',
          status: 'pending',
          createdAt: '2026-12-25T01:00:00.000Z',
          updatedAt: '2026-12-25T01:00:01.000Z',
          snapshot: {
            prompt: '合成晨雾山谷',
            profileKey: 'ic-image',
            aspectRatio: '16:9',
            count: 1,
            references: [],
          },
          registered: [],
          usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70 },
        },
      ],
    }),
  )
  assert.deepEqual(stored?.tasks[0]?.usage, { inputTokens: 50, outputTokens: 20, totalTokens: 70 })
})
