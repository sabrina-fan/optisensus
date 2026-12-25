import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmFailureStatus } from '../src/jm/errors.ts'
import {
  compactPrompt,
  JM_MAX_PROMPT_CHARS,
  JM_PROMPT_TEXT_BUDGET,
  JM_SEGMENT_MAX_SECONDS,
  JM_SEGMENT_MIN_SECONDS,
  normalizePromptText,
  utf16Length,
  validatePromptBudget,
  validateSegmentDuration,
} from '../src/jm/prompt-budget.ts'
import {
  applyPromptEdits,
  buildApiLimitComparison,
  buildPromptSegmentsView,
  carryPromptOverrides,
} from '../src/jm/prompt-edits.ts'
import {
  automaticPrompt,
  JM_DEFAULT_WARDROBE,
  normalizeShootingMode,
  promptFor,
} from '../src/jm/prompt-rules.ts'
import {
  assertTailSourceSize,
  buildTailFrameRequestV2,
  isTailCacheValid,
  tailFrameView,
  validatePngHeader,
} from '../src/jm/tail-frame.ts'
import type { JmSegment, JmTailFrameState } from '../src/jm/types.ts'

function errorOf(run: () => unknown): Error & { code?: string } {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof Error)
    return error as Error & { code?: string }
  }
  throw new Error('预期抛出错误')
}

function makePngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return buf
}

function sampleTask(overrides: Record<string, unknown> = {}) {
  const segments: JmSegment[] = [
    {
      index: 1,
      text: '欢迎来到今天的口播测试。',
      duration: 5,
      speech_rate: 2.2,
      status: 'draft',
      cost: 0,
      file: null,
    },
    {
      index: 2,
      text: '关键一点是保持画面连贯。',
      duration: 10,
      speech_rate: 1.1,
      status: 'draft',
      cost: 0,
      file: null,
    },
  ]
  return {
    id: 'jmt_prompt_1',
    shootingMode: 'tripod' as const,
    wardrobe: JM_DEFAULT_WARDROBE,
    scene: '安静的米色客厅，人物坐在沙发上，白天自然光。',
    segments,
    modelProfileKey: null,
    tailFrameState: null as JmTailFrameState | null,
    promptHistory: [] as JmSegment[],
    ...overrides,
  }
}

test('5～30 秒整数时长边界校验拒绝越界与非整数', () => {
  assert.equal(JM_SEGMENT_MIN_SECONDS, 5)
  assert.equal(JM_SEGMENT_MAX_SECONDS, 30)
  assert.equal(validateSegmentDuration(5, 1), 5)
  assert.equal(validateSegmentDuration(30, 1), 30)
  for (const invalid of [4, 31, 5.5, 29.9, Number.NaN, Number.POSITIVE_INFINITY, '10', null]) {
    const err = errorOf(() => validateSegmentDuration(invalid, 2))
    assert.equal(err.code, 'JM_SEGMENTS_INVALID')
    assert.match(err.message, /第2段须有台词，时长为5—30整秒/u)
  }
})

test('14500 个 UTF-16 代码单元边界精确计入代理对表情并拒绝越界', () => {
  assert.equal(JM_PROMPT_TEXT_BUDGET, 14_500)
  assert.equal(JM_MAX_PROMPT_CHARS, 15_000)
  const asciiExact = 'a'.repeat(14_500)
  assert.equal(utf16Length(asciiExact), 14_500)
  assert.equal(validatePromptBudget(asciiExact), 14_500)
  const asciiOver = 'a'.repeat(14_501)
  const asciiErr = errorOf(() => validatePromptBudget(asciiOver))
  assert.equal(asciiErr.code, 'JM_PROMPT_TOO_LONG')
  assert.match(asciiErr.message, /14501字符.*14500.*15000/u)
  assert.equal(jmFailureStatus('JM_PROMPT_TOO_LONG'), 422)

  // Emoji 😀 occupies 1 Unicode code point but 2 UTF-16 code units.
  const emojiExact = '😀'.repeat(7250)
  assert.equal(Array.from(emojiExact).length, 7250)
  assert.equal(utf16Length(emojiExact), 14_500)
  assert.equal(validatePromptBudget(emojiExact), 14_500)
  const emojiPlusOne = `${emojiExact}x`
  assert.equal(utf16Length(emojiPlusOne), 14_501)
  assert.equal(errorOf(() => validatePromptBudget(emojiPlusOne)).code, 'JM_PROMPT_TOO_LONG')
  const emojiOver = '😀'.repeat(7251)
  assert.equal(utf16Length(emojiOver), 14_502)
  assert.equal(errorOf(() => validatePromptBudget(emojiOver)).code, 'JM_PROMPT_TOO_LONG')

  const cjkExact = '中'.repeat(14_500)
  assert.equal(validatePromptBudget(cjkExact), 14_500)
  assert.equal(errorOf(() => validatePromptBudget('中'.repeat(14_501))).code, 'JM_PROMPT_TOO_LONG')
  assert.equal(normalizePromptText('  第一行\r\n第二行\r第三行  '), '第一行\n第二行\n第三行')
})

test('提示词精简保护台词服装场景，仅超万字时去重镜头表前重复句并拒绝保留标记', () => {
  const repeatedRule = '这是一条用于测试重复去重的长规则说明文字。'
  const protectedLine = '这是用户必须逐字保留的台词。'
  const shotTable = '全片约2个完整镜头：镜头一保留原样。' + repeatedRule
  const longText = `${protectedLine}${repeatedRule.repeat(520)}${shotTable}`
  assert.ok(utf16Length(longText) > 10_000)
  const compacted = compactPrompt(longText, [protectedLine])
  assert.ok(compacted.includes(protectedLine))
  assert.ok(compacted.includes(shotTable))
  assert.ok(utf16Length(compacted) < utf16Length(longText))

  const reserved = '前缀\ue000STUDIO_PROTECTED_0\ue001后缀'
  const err = errorOf(() => compactPrompt(reserved, ['前缀']))
  assert.equal(err.code, 'JM_PROMPT_INVALID')
  assert.match(err.message, /保留标记/u)
})

test('自动提示词保留运镜、人物、服装、场景、声音、语速与首段尾帧分工', () => {
  assert.equal(normalizeShootingMode(undefined), 'tripod')
  assert.equal(normalizeShootingMode('selfie'), 'selfie')
  assert.equal(errorOf(() => normalizeShootingMode('drone')).code, 'INVALID_JM_INPUT')

  const tripodTask = sampleTask({ shootingMode: 'tripod' })
  const seg1 = automaticPrompt(tripodTask, tripodTask.segments[0]!)
  const seg2 = automaticPrompt(tripodTask, tripodTask.segments[1]!)
  assert.match(seg1, /生成5秒9:16竖屏真人纯口播.*第1段/u)
  assert.match(seg1, /人物参考视频只用于人物身份/u)
  assert.match(seg1, /目标服装：米白色西装外套/u)
  assert.match(seg1, /目标场景：安静的米色客厅/u)
  assert.match(seg1, /固定机位中近景/u)
  assert.match(seg1, /无活体动物/u)
  assert.match(seg1, /禁止.*BGM/u)
  assert.match(seg1, /台词：“欢迎来到今天的口播测试。”/u)
  assert.match(seg1, /约0\.3秒/u)
  assert.ok(utf16Length(seg1) <= JM_PROMPT_TEXT_BUDGET)

  assert.match(seg2, /生成10秒9:16竖屏真人纯口播.*第2段/u)
  assert.match(seg2, /接缝优先/u)
  assert.match(seg2, /始终引用第一段尾帧，不使用第二段或其他段的尾帧/u)
  assert.match(seg2, /人物参考.*第一段尾帧.*音色参考/u)
  assert.match(seg2, /延续第一段尾帧已有固定机位/u)
  assert.match(seg2, /结尾自然收声/u)
  assert.match(seg2, /台词：“关键一点是保持画面连贯。”/u)
  assert.ok(utf16Length(seg2) <= JM_PROMPT_TEXT_BUDGET)

  const selfieTask = sampleTask({ shootingMode: 'selfie' })
  const selfie1 = automaticPrompt(selfieTask, selfieTask.segments[0]!)
  const selfie2 = automaticPrompt(selfieTask, selfieTask.segments[1]!)
  assert.match(selfie1, /手持自拍口播/u)
  assert.match(selfie2, /延续第一段尾帧已有的持机高度/u)

  const customSeg: JmSegment = { ...tripodTask.segments[0]!, prompt_override: '自定义提示词' }
  assert.equal(promptFor(tripodTask, customSeg), '自定义提示词')
})

test('逐段提示词编辑幂等、超限原子回滚与恢复自动', () => {
  const task = sampleTask()
  task.segments[0]!.prompt_override = '旧的自定义提示'
  task.segments[0]!.prompt = '旧的自定义提示'

  const same = applyPromptEdits(task, [{ index: 1, text: '  旧的自定义提示\r\n' }])
  assert.equal(same.changed, false)
  assert.equal(same.segments[0]!.prompt_override, '旧的自定义提示')

  const overErr = errorOf(() =>
    applyPromptEdits(task, [
      { index: 2, text: '第二段合法修改' },
      { index: 1, text: '😀'.repeat(7251) },
    ]),
  )
  assert.equal(overErr.code, 'JM_PROMPT_TOO_LONG')
  assert.equal(task.segments[0]!.prompt_override, '旧的自定义提示')
  assert.equal(task.segments[1]!.prompt_override, undefined)

  const updated = applyPromptEdits(task, [{ index: 2, text: '第二段自定义提示' }])
  assert.equal(updated.changed, true)
  assert.equal(updated.segments[1]!.prompt_override, '第二段自定义提示')
  assert.equal(updated.segments[1]!.prompt, '第二段自定义提示')
  assert.equal(updated.changes.length, 1)

  const reset = applyPromptEdits({ ...task, segments: updated.segments }, [{ index: 1, text: '   ' }])
  assert.equal(reset.changed, true)
  assert.equal(reset.segments[0]!.prompt_override, undefined)
  const resetPrompt = reset.segments[0]!.prompt
  assert.ok(typeof resetPrompt === 'string')
  assert.match(resetPrompt, /生成5秒9:16竖屏真人纯口播/u)

  const busyTask = sampleTask({ segments: [{ ...task.segments[0]!, status: 'submitted' }] })
  const busyErr = errorOf(() => applyPromptEdits(busyTask, [{ index: 1, text: '尝试覆盖' }]))
  assert.equal(busyErr.code, 'JM_SEGMENT_BUSY')
  assert.equal(jmFailureStatus('JM_SEGMENT_BUSY'), 409)

  assert.equal(
    errorOf(() =>
      applyPromptEdits(task, [
        { index: 1, text: 'a' },
        { index: 1, text: 'b' },
      ]),
    ).code,
    'INVALID_JM_INPUT',
  )
  assert.equal(errorOf(() => applyPromptEdits(task, [{ index: 9, text: 'a' }])).code, 'INVALID_JM_INPUT')
})

test('逐段提示词重分段延续唯一匹配并拒绝歧义定位', () => {
  const previous: JmSegment[] = [
    {
      index: 1,
      text: '唯一句子。',
      duration: 5,
      status: 'draft',
      cost: 0,
      file: null,
      prompt_override: '保留我',
    },
    {
      index: 2,
      text: '重复。',
      duration: 5,
      status: 'draft',
      cost: 0,
      file: null,
      prompt_override: '丢弃我',
    },
  ]
  const next: JmSegment[] = [
    { index: 1, text: '新增开头。', duration: 5, status: 'draft', cost: 0, file: null },
    { index: 2, text: '唯一句子。', duration: 5, status: 'draft', cost: 0, file: null },
    { index: 3, text: '重复。', duration: 5, status: 'draft', cost: 0, file: null },
    { index: 4, text: '重复。', duration: 5, status: 'draft', cost: 0, file: null },
  ]
  const carried = carryPromptOverrides(previous, next)
  assert.equal(carried[1]!.prompt_override, '保留我')
  assert.equal(carried[2]!.prompt_override, undefined)
  assert.equal(carried[3]!.prompt_override, undefined)

  const ambigErr = errorOf(() =>
    applyPromptEdits({ ...sampleTask(), segments: next }, [{ index: 2, text: '无法定位' }], previous),
  )
  assert.equal(ambigErr.code, 'JM_SEGMENTS_INVALID')
  assert.match(ambigErr.message, /重新分段后无法定位第2段的提示词/u)
})

test('逐段提示词视图统计 UTF-16 与首段尾帧引用', () => {
  const task = sampleTask()
  const updated = applyPromptEdits(task, [{ index: 2, text: '第二段自定义提示' }])
  const views = buildPromptSegmentsView({ ...task, segments: updated.segments })
  assert.equal(views[0]?.uses_first_segment_tail_frame, false)
  assert.equal(views[1]?.uses_first_segment_tail_frame, true)
  assert.equal(views[1]?.is_custom, true)
  assert.equal(views[1]?.utf16_length, utf16Length('第二段自定义提示'))
  assert.equal(views[1]?.remaining_utf16, JM_PROMPT_TEXT_BUDGET - utf16Length('第二段自定义提示'))
})

test('API 限制对照表区分本地约束、模拟器与未联调真实 API 及模型参数', () => {
  const comparison = buildApiLimitComparison({
    profileKey: 'seedance-video',
    displayName: '合成 Seedance 模型',
    configVersion: 2,
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 4000 },
      durationSec: { type: 'integer', required: false, min: 4, max: 12 },
    },
  })
  assert.equal(comparison.local.min_duration_sec, 5)
  assert.equal(comparison.local.max_duration_sec, 30)
  assert.equal(comparison.local.prompt_max_utf16, 14_500)
  assert.equal(comparison.local.provider_web_max_utf16, 15_000)
  assert.equal(comparison.simulator.min_duration_sec, 1)
  assert.equal(comparison.simulator.max_duration_sec, 30)
  assert.equal(comparison.simulator.prompt_max_utf16, null)
  assert.equal(comparison.live_api.status, 'unverified')
  assert.equal(comparison.selected_model?.prompt_max_length, 4000)
  assert.equal(comparison.selected_model?.min_duration_sec, 4)
  assert.equal(comparison.selected_model?.max_duration_sec, 12)
  assert.ok(comparison.differences.length >= 2)
})

function sampleTailFrameFixture(): {
  sourceA: NonNullable<JmTailFrameState['source']>
  state: JmTailFrameState
} {
  const sourceA = {
    platformVersionId: 'av-first-1',
    holderId: 'jm-task:jmt_1:first-segment',
    fileName: '首段A.mp4',
    contentType: 'video/mp4',
    byteSize: 2048,
    sha256: 'a'.repeat(64),
    width: 720,
    height: 1280,
    boundAt: '2026-12-25T00:00:00.000Z',
  }
  const state: JmTailFrameState = {
    source: sourceA,
    cache: {
      platformVersionId: 'av-tail-1',
      holderId: 'jm-task:jmt_1:tail-frame',
      sourceVersionId: 'av-first-1',
      sourceSha256: 'a'.repeat(64),
      imageSha256: 'b'.repeat(64),
      byteSize: 4096,
      contentType: 'image/png',
      width: 720,
      height: 1280,
      extractedAt: '2026-12-25T00:00:01.000Z',
      executionId: 'exec-1',
      actualPts: 149,
      actualTimeBaseNumerator: 1,
      actualTimeBaseDenominator: 25,
      policyVersion: 1,
      policyFingerprint: 'f'.repeat(64),
    },
    invalidatedAt: null,
    invalidationReason: null,
    history: [],
  }
  return { sourceA, state }
}

test('尾帧校验识别 PNG 头与 720P 门禁', () => {
  assert.equal(validatePngHeader(makePngHeader(720, 1280), { width: 720, height: 1280 }), true)
  assert.equal(validatePngHeader(makePngHeader(480, 854), { width: 720, height: 1280 }), false)
  assert.equal(validatePngHeader(Buffer.from('not-a-png'), { width: 720, height: 1280 }), false)

  assert.doesNotThrow(() => assertTailSourceSize({ width: 720, height: 1280 }))
  assert.doesNotThrow(() => assertTailSourceSize({ width: 1080, height: 1920 }))
  const smallErr = errorOf(() => assertTailSourceSize({ width: 480, height: 854 }))
  assert.equal(smallErr.code, 'JM_TAIL_FRAME_SOURCE_TOO_SMALL')
  assert.match(smallErr.message, /480×854.*720P/u)
  assert.equal(jmFailureStatus('JM_TAIL_FRAME_SOURCE_TOO_SMALL'), 422)
})

test('尾帧缓存仅在源版本、摘要和尺寸一致时复用', () => {
  const { sourceA, state } = sampleTailFrameFixture()
  assert.equal(isTailCacheValid(state, sourceA), true)
  assert.equal(isTailCacheValid(state, { ...sourceA, sha256: 'c'.repeat(64) }), false)
  assert.equal(isTailCacheValid(state, { ...sourceA, platformVersionId: 'av-first-2' }), false)
  assert.equal(isTailCacheValid(state, { ...sourceA, width: 480, height: 854 }), false)
})

test('尾帧 V2 请求固定尾帧策略并构建幂等键', () => {
  const { sourceA } = sampleTailFrameFixture()
  const req = buildTailFrameRequestV2({
    taskId: 'jmt_1',
    context: {
      clientId: 'client-1',
      environment: 'test',
      tenantId: 'tenant-1',
      namespace: 'ns_abc',
      actorId: 'usr_1',
      traceId: 'trace-1',
    },
    source: sourceA,
    readGrantUrl: 'https://storage.local/read',
    readGrantExpiresAt: '2026-12-25T01:00:00.000Z',
    writeGrantUrl: 'https://storage.local/write',
    writeGrantExpiresAt: '2026-12-25T01:00:00.000Z',
  })
  assert.equal(req.contractVersion, '0.2.0')
  assert.equal(req.operation, 'media.frame')
  assert.deepEqual(req.selection, { strategy: 'tail' })
  assert.deepEqual(req.output, { format: 'png', sizing: { mode: 'source' } })
  assert.equal(req.transfer.writeGrant.contentType, 'image/png')
  assert.match(req.idempotencyKey, /^jm-tail-[a-f0-9]{32}$/u)
})

test('尾帧脱敏视图不泄露平台版本、持有者与授权', () => {
  const { state } = sampleTailFrameFixture()
  const view = tailFrameView(state)
  const serialized = JSON.stringify(view)
  assert.equal(view.cache_ready, true)
  assert.equal(view.cache?.width, 720)
  assert.equal(view.cache?.height, 1280)
  assert.equal(view.cache?.actual_pts, 149)
  for (const hidden of [
    'platformVersionId',
    'holderId',
    'readGrant',
    'writeGrant',
    'objectVersion',
    'expiresAt',
    'av-first-1',
    'av-tail-1',
  ]) {
    assert.ok(!serialized.includes(hidden), `tailFrameView 不得泄露 ${hidden}`)
  }
})
