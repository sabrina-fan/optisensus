import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PopostError,
  POPOST_ENGINES,
  atempoRate,
  assertTotalFrames,
  buildSceneHtml,
  extendedSeconds,
  framesFor,
  narrationTextOf,
  parseCreateProjectBody,
  parsePatchProjectBody,
  parsePreviewBody,
  parseRenderBody,
  parsePopostApprovals,
  requirePopostEngine,
  resolvePopostEngines,
  voiceSourceOf,
} from '../src/popost/index.ts'

function baseSpec(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'video',
    width: 720,
    height: 1280,
    style: 'dissolve',
    voice: {
      enabled: true,
      voice: 'authorized-voice-a',
      profileKey: 'synthesis-default',
    },
    scenes: [
      {
        heading: '第一镜',
        body: '清晨的窗台',
        seconds: 3,
        visualVersionId: 'av_visual_1',
        audioVersionId: 'av_voice_1',
      },
      {
        heading: '第二镜',
        body: '旁白由合成生成',
        narration: '第二镜旁白',
        seconds: 2,
      },
    ],
    ...overrides,
  }
}

test('旁白来源：上传配音优先保留，仅无配音镜头在开启旁白时合成', () => {
  const uploaded = {
    heading: '标题',
    body: '正文',
    narration: null,
    seconds: 2,
    visualVersionId: null,
    audioVersionId: 'av_a',
  }
  const synthesized = { ...uploaded, audioVersionId: null }
  const silent = { ...uploaded, audioVersionId: null }
  assert.equal(voiceSourceOf(uploaded, true), 'uploaded')
  assert.equal(voiceSourceOf(synthesized, true), 'synthesized')
  assert.equal(voiceSourceOf(silent, false), 'none')
  assert.equal(voiceSourceOf(uploaded, false), 'uploaded')
})

test('旁白文本沿用标题正文拼接与标点去重规则', () => {
  const base = {
    heading: '标题！',
    body: '正文内容',
    narration: null,
    seconds: 2,
    visualVersionId: null,
    audioVersionId: null,
  }
  assert.equal(narrationTextOf(base), '标题！正文内容')
  assert.equal(narrationTextOf({ ...base, heading: '标题？', body: '正文。' }), '标题？正文。')
  assert.equal(narrationTextOf({ ...base, heading: '只有标题', body: '' }), '只有标题')
  assert.equal(narrationTextOf({ ...base, narration: ' 显式旁白 ' }), '显式旁白')
  assert.equal(narrationTextOf({ ...base, narration: '   ' }), '标题！正文内容')
  assert.equal(narrationTextOf({ ...base, heading: '', body: '' }), '')
})

test('自动旁白变速、时长延长与帧数对齐原版公式', () => {
  assert.equal(atempoRate(10.886, 5), 1.3)
  assert.equal(atempoRate(1.5, 3), 1)
  assert.equal(atempoRate(2, 1), 1.3)
  assert.equal(atempoRate(1, 3).toFixed(5), '1.00000')
  assert.equal(extendedSeconds(5, 8.355), 8.5)
  assert.equal(framesFor(8.5), 255)
  assert.equal(extendedSeconds(1, 0.8), 1)
  assert.equal(extendedSeconds(2, 29.99), 30)
  assert.equal(extendedSeconds(2, 29.7), 895 / 30)
  assert.throws(
    () => extendedSeconds(2, 30.01, 1),
    (error: unknown) =>
      error instanceof PopostError &&
      error.code === 'POPOST_NARRATION_TOO_LONG' &&
      error.message === '第 2 段旁白超过 30 秒，请拆分为多个镜头',
  )
  assert.doesNotThrow(() => assertTotalFrames(180 * 30))
  assert.throws(
    () => assertTotalFrames(180 * 30 + 1),
    (error: unknown) =>
      error instanceof PopostError &&
      error.code === 'POPOST_NARRATION_TOO_LONG' &&
      error.message === '配音后的成片超过 180 秒，请拆成两条制作',
  )
})

test('创建与更新工程严格校验场景规格并补充默认值', () => {
  const created = parseCreateProjectBody({
    requestKey: 'popost-create-1',
    name: '合成场景工程',
    spec: baseSpec(),
  })
  assert.equal(created.name, '合成场景工程')
  assert.equal(created.spec.fps, 30)
  assert.equal(created.spec.fontFamily, 'Noto Sans CJK SC')
  assert.equal(created.spec.script, null)
  assert.deepEqual(created.spec.voice, {
    enabled: true,
    voice: 'authorized-voice-a',
    profileKey: 'synthesis-default',
    parameters: {},
  })
  assert.equal(created.spec.scenes[0]?.narration, null)
  assert.equal(created.spec.scenes[0]?.audioVersionId, 'av_voice_1')
  assert.equal(created.spec.scenes[1]?.visualVersionId, null)

  const graphic = parseCreateProjectBody({
    requestKey: 'popost-create-graphic',
    name: '图文工程',
    spec: baseSpec({
      format: 'graphic',
      width: undefined,
      height: undefined,
      voice: { enabled: false },
      scenes: [{ heading: '只有一页', body: '图文正文', seconds: 2 }],
    }),
  })
  assert.equal(graphic.spec.width, 1080)
  assert.equal(graphic.spec.height, 1350)
  assert.deepEqual(graphic.spec.voice, { enabled: false, voice: null, profileKey: null, parameters: {} })

  const patched = parsePatchProjectBody({
    expectedVersion: 1,
    name: '改名工程',
    spec: baseSpec({ style: 'signal', fontFamily: 'Noto Sans CJK SC' }),
  })
  assert.equal(patched.expectedVersion, 1)
  assert.equal(patched.spec?.style, 'signal')
})

test('非法场景、越界尺寸、身份字段与本地路径均拒绝', () => {
  const invalid = (body: unknown): void => {
    assert.throws(
      () => parseCreateProjectBody(body),
      (error: unknown) => error instanceof PopostError && error.code === 'POPOST_INVALID_INPUT',
    )
  }
  invalid({ requestKey: 'k', name: '名', spec: baseSpec(), ownerNamespace: 'ns' })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec(), localPath: '/tmp/a' })
  invalid({ requestKey: 'bad key', name: '名', spec: baseSpec() })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ width: 721 }) })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ width: 1920, height: 1082 }) })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ format: 'audio' }) })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ style: 'wipe' }) })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ fps: 60 }) })
  invalid({ requestKey: 'k', name: '名', spec: baseSpec({ scenes: [] }) })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ scenes: [{ heading: '', body: '正文', seconds: 2 }] }),
  })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ scenes: [{ heading: '标题', body: '正文', seconds: 31 }] }),
  })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ scenes: [{ heading: '标题', body: '正文', seconds: 0.1 }] }),
  })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ voice: { enabled: true, voice: null, profileKey: 'p' } }),
  })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ scenes: [{ heading: '标题', body: '正文', seconds: 2, path: '/etc/passwd' }] }),
  })
  invalid({
    requestKey: 'k',
    name: '名',
    spec: baseSpec({ scenes: [{ heading: '标题', body: '正文', seconds: 2, narration: '字'.repeat(2001) }] }),
  })
  assert.throws(
    () => parsePatchProjectBody({ expectedVersion: 0, name: '再改名' }),
    (error: unknown) => error instanceof PopostError && error.code === 'POPOST_INVALID_INPUT',
  )
})

test('预览与整片请求只接受受控字段与引擎枚举', () => {
  assert.deepEqual(parsePreviewBody({ requestKey: 'preview-1' }), {
    requestKey: 'preview-1',
    engine: 'self',
    version: null,
  })
  assert.deepEqual(parseRenderBody({ requestKey: 'render-1', engine: 'internal-popost', version: 2 }), {
    requestKey: 'render-1',
    engine: 'internal-popost',
    version: 2,
  })
  for (const body of [
    {},
    { requestKey: 'k', engine: 'remotion' },
    { requestKey: 'k', version: 0 },
    { requestKey: 'k', path: '/tmp/x' },
    { requestKey: 'k', ownerNamespace: 'ns' },
  ]) {
    assert.throws(
      () => parseRenderBody(body),
      (error: unknown) => error instanceof PopostError && error.code === 'POPOST_INVALID_INPUT',
    )
  }
})

test('内部许可适配独立门控：默认阻断，单组织内部批准后放行', () => {
  assert.deepEqual(
    POPOST_ENGINES.map((engine) => engine.id),
    ['self', 'internal-popost'],
  )
  const defaults = resolvePopostEngines({})
  assert.equal(defaults.find((engine) => engine.engine === 'self')?.license.state, 'approved')
  assert.equal(defaults.find((engine) => engine.engine === 'self')?.license.internalOnly, false)
  assert.equal(defaults.find((engine) => engine.engine === 'internal-popost')?.license.state, 'blocked')
  assert.doesNotThrow(() => requirePopostEngine('self'))
  assert.throws(
    () => requirePopostEngine('internal-popost', {}),
    (error: unknown) =>
      error instanceof PopostError &&
      error.code === 'POPOST_LICENSE_BLOCKED' &&
      error.message.includes('Popost'),
  )
  const approved = {
    'internal-popost': {
      approved: true,
      basis: '单组织内部使用书面许可',
      evidenceRef: 'ENG-RIGHTS#popost',
      approvedVersion: '4.6.28-compatible',
      singleOrganization: true,
      internalOnly: true,
      licenseNotice: '仅限单组织内部验证使用。',
    },
  }
  const rawApproval = JSON.stringify(approved)
  const parsed = parsePopostApprovals(rawApproval)
  assert.equal(parsed['internal-popost'].approved, true)
  assert.equal(parsed['internal-popost'].internalOnly, true)
  const resolved = resolvePopostEngines({ OPTISENSUS_POPOST_APPROVAL: rawApproval })
  const internal = resolved.find((engine) => engine.engine === 'internal-popost')
  assert.equal(internal?.license.state, 'approved')
  assert.equal(internal?.license.internalOnly, true)
  assert.equal(internal?.license.approvedVersion, '4.6.28-compatible')
  assert.equal(
    requirePopostEngine('internal-popost', { OPTISENSUS_POPOST_APPROVAL: rawApproval }).engine,
    'internal-popost',
  )
  const notSingleOrg = JSON.stringify({
    'internal-popost': { ...approved['internal-popost'], singleOrganization: false },
  })
  assert.equal(
    resolvePopostEngines({ OPTISENSUS_POPOST_APPROVAL: notSingleOrg }).find(
      (engine) => engine.engine === 'internal-popost',
    )?.license.state,
    'blocked',
  )
  assert.throws(
    () => requirePopostEngine('internal-popost', { OPTISENSUS_POPOST_APPROVAL: '{not-json' }),
    (error: unknown) => error instanceof PopostError && error.code === 'POPOST_LICENSE_BLOCKED',
  )
})

test('场景 HTML 转义文本、暴露受控字体选择器且无外链资源', () => {
  const spec = parseCreateProjectBody({
    requestKey: 'html-1',
    name: 'HTML 场景',
    spec: baseSpec({ scenes: [{ heading: '<script>警告</script>', body: '正文 & 内容', seconds: 2 }] }),
  }).spec
  const html = buildSceneHtml({
    spec,
    scene: spec.scenes[0]!,
    index: 0,
    count: 60,
    overlay: false,
  })
  assert.match(html, /lang="zh-CN"/u)
  assert.match(html, /id="popost-caption"/u)
  assert.match(html, /Noto Sans CJK SC/u)
  assert.match(html, /&lt;script&gt;警告&lt;\/script&gt;/u)
  assert.match(html, /正文 &amp; 内容/u)
  assert.ok(!html.includes('<script>警告'))
  assert.ok(!/https?:\/\//u.test(html))
  assert.ok(!html.includes('http://'))
  assert.ok(!html.includes('https://'))
  const overlay = buildSceneHtml({
    spec,
    scene: spec.scenes[0]!,
    index: 0,
    count: 60,
    overlay: true,
  })
  assert.match(overlay, /data-overlay="true"/u)
})

test('IC-014 三个批准开关不能替代授权依据和凭证引用', () => {
  const approval = { approved: true, singleOrganization: true, internalOnly: true }
  for (const detail of [
    {},
    { basis: '内部验证' },
    { evidenceRef: 'license-record' },
    { basis: '  ', evidenceRef: 'license-record' },
    { basis: '内部验证', evidenceRef: '\n' },
  ]) {
    const env = {
      OPTISENSUS_POPOST_APPROVAL: JSON.stringify({ 'internal-popost': { ...approval, ...detail } }),
    }
    assert.throws(() => requirePopostEngine('internal-popost', env), { code: 'POPOST_LICENSE_BLOCKED' })
    assert.equal(
      resolvePopostEngines(env).find((item) => item.engine === 'internal-popost')?.runtime.available,
      false,
    )
    assert.equal(requirePopostEngine('self', env).runtime.available, true)
  }
})
