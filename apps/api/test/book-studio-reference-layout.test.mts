import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const { layoutsCore } = (await import(
  new URL('../dist/book-studio-production-operations.js', import.meta.url).href
)) as typeof import('../src/book-studio-production-operations.ts')
const { applyDraftPatch } = (await import(
  new URL('../dist/book-studio-draft-rules.js', import.meta.url).href
)) as typeof import('../src/book-studio-draft-rules.ts')
import { probeBase, jpegBytes } from './support/frame-studio-policy-fixtures.mts'

const hash = (x: string | Buffer) => createHash('sha256').update(x).digest('hex')
const palette = { bg: '#123456', ink: '#ABCDEF', accent: '#aaaa00', paper: '#ffffff' }
const observation = { composition: '分层', palette }
const plan = {
  scenePlan: [
    { id: 'scene-1', motion: 'page-turn', title: '页', reason: '进入章节', tokens: ['短语'] },
    { id: 'scene-2', motion: 'branch-map', title: '图', reason: '分支' },
  ],
}
const source = readFileSync(
  new URL('../../../references/CY-Studio/app/book_render.py', import.meta.url),
  'utf8',
)
const prompts = [...source.matchAll(/prompt='''([^']+)'''/gu)].map((m) => m[1])
const scope = {
  userId: 'u',
  workspaceId: 'ws',
  workbench: 'cy' as const,
  ownerNamespace: 'ns',
  role: 'admin' as const,
  canWrite: true,
}
const script = '正文。结尾。'
const draft = {
  id: 'd',
  revision: 2,
  script,
  pageRefs: [3],
  styleIds: [],
  referenceVideo: { assetId: 'a', projectId: 'p', versionId: 'av_1' },
  audio: { sha256: 'audio' },
  locked: {
    revision: 2,
    frames: 180,
    fps: 30,
    scriptHash: hash(script),
    audioHash: 'audio',
    captions: [
      { from: 0, to: 140, text: '正文。' },
      { from: 140, to: 180, text: '结尾。' },
    ],
  },
}
import * as gateway from './support/book-studio-reference-gateway.mts'
function fixture(answers: unknown[] = [observation, plan], materials = false) {
  const requests: gateway.Request[] = []
  const points: number[] = []
  const frames = Array.from({ length: 6 }, (_, i) => Buffer.concat([jpegBytes(480, 270), Buffer.from([i])]))
  let layoutInputs: import('../src/books/studio-types.ts').StudioDraft['layoutInputs']
  let layoutAttempts: Record<string, number> = {}
  const runtime = {
    selections: {
      selectedFor: () => ({
        profileKey: gateway.profile.profileKey,
        defaultParameters: { reasoningEffort: 'medium' },
      }),
    },
    database: { store: () => ({}) },
    ...mediaFixture(points, frames),
    gateway: gateway.gatewayFixture(requests, answers),
    renderer: {
      resizeReference: (_: Buffer, width: number) => jpegBytes(width, 224),
      renderLayoutPreviews: () => [0, 1, 2].map((option) => ({ option, bytes: Buffer.from([option]) })),
    },
    save: (
      _: unknown,
      _scope: unknown,
      _loaded: unknown,
      state: import('../src/books/studio-types.ts').StudioState,
    ) => {
      layoutInputs = state.drafts[0]?.layoutInputs
      layoutAttempts = state.drafts[0]?.layoutAttempts ?? {}
      return { state, detail: { book: { id: 'b', title: '图书' } } }
    },
  }
  async function run(styles: string[] = [], video = true) {
    const result = await layoutsCore(
      runtime as unknown as import('../src/book-studio-runtime.ts').BookStudioRuntime,
      {} as import('../src/book-store.ts').BookStore,
      scope,
      {
        detail: { book: { id: 'b', title: '图书' } },
        state: {
          drafts: [
            {
              ...draft,
              gallery: materials ? filesForPaper : null,
              layoutAttempts,
              layoutInputs,
              styleIds: styles,
              referenceVideo: video ? draft.referenceVideo : null,
            },
          ],
        },
      } as unknown as import('../src/book-studio-runtime.ts').LoadedStudio,
      { draftId: 'd' },
    )
    return result.state.drafts[0]!
  }
  return { run, requests, points, frames, runtime }
}
test('CY-011 四秒片六帧、两轮完整请求、镜头与同工程三帧预览', async () => {
  const { run, points, requests, frames } = fixture()
  const result = await run()
  assert.deepEqual(points, [0, 0.4, 0.8, 2.08, 2.48, 2.88])
  assert.deepEqual(requests[0]!.input.messages, [
    { role: 'system', content: prompts[0] },
    {
      role: 'user',
      content: ['0.00', '0.40', '0.80', '2.08', '2.48', '2.88'].flatMap((time, i) => [
        { type: 'text', text: '参考视频 ' + time + ' 秒' },
        {
          type: 'image_asset',
          sample: { assetVersionId: 'av_frame_' + i, digest: hash(frames[i]!), mediaType: 'image/jpeg' },
        },
      ]),
    },
  ])
  const expected =
    '{"book": "图书", "scenes": [{"id": "scene-1", "from": 0, "to": 140, "title": "正文", "text": "正文。", "tokens": ["正文"], "motion": "type-reveal", "reason": "问题开场，先呈现核心矛盾", "page": 3, "media": null}, {"id": "scene-2", "from": 140, "to": 180, "title": "结尾", "text": "结尾。", "tokens": ["结尾"], "motion": "book-close", "reason": "回到图书和购买行动", "page": 3, "media": null}], "reference": {"composition": "分层", "palette": {"bg": "#123456", "ink": "#ABCDEF", "accent": "#aaaa00", "paper": "#ffffff"}}, "motions": ["type-reveal", "branch-map", "step-route", "split-compare", "page-focus", "keyword-stack", "orbit-detail", "timeline-path", "page-turn", "mask-uncover", "grid-explode", "book-close"]}'
  assert.deepEqual(requests[1]!.input.messages, [
    { role: 'system', content: prompts[1] },
    { role: 'user', content: expected },
  ])
  assert.deepEqual(
    result.scenes.map((s: { motion: string }) => s.motion),
    ['page-turn', 'branch-map'],
  )
  assert.deepEqual(
    result.layouts.map((l: { frame: number }) => l.frame),
    [30, 170, 170],
  )
  assert.equal(new Set(result.layouts.map((l: { project: string }) => l.project)).size, 1)
  assert.deepEqual(result.layouts[2]!.palette, palette)
  const changed = applyDraftPatch(
    { ...result, approved: { option: 2, revision: 2, layoutVersion: 'l', created: 'now' } },
    { referenceVideo: null },
  )
  assert.equal(changed.approved, null)
  assert.deepEqual(changed.locked, { ...draft.locked, revision: 3 })
  assert.deepEqual(changed.audio, draft.audio)
  await run()
  assert.deepEqual(
    requests.slice(0, 2).map((x) => x.idempotencyKey),
    requests.slice(2).map((x) => x.idempotencyKey),
  )
})
const fusion = {
  palette,
  scenePlan: [
    { id: 'scene-2', motion: 'orbit-detail', title: '细节', reason: '展开', sourceIds: ['paper'] },
    { id: 'scene-1', motion: 'grid-explode', title: '全书', reason: '封面', sourceIds: ['paper'] },
  ],
}
test('风格可独立融合，也可按参考规划再融合并保持来源和词组', async () => {
  const only = fixture([fusion])
  const styled = await only.run(['paper'], false)
  assert.equal(only.requests.length, 1)
  assert.equal(styled.referenceAnalysis, null)
  assert.deepEqual(styled.scenes[0]?.styleSources, ['paper'])
  const mixed = fixture([observation, plan, fusion])
  const out = await mixed.run(['paper'])
  const user =
    '{"scenes": [{"id": "scene-1", "from": 0, "to": 140, "title": "页", "text": "正文。", "tokens": ["短语"], "motion": "page-turn", "reason": "进入章节", "page": 3, "media": null}, {"id": "scene-2", "from": 140, "to": 180, "title": "图", "text": "结尾。", "tokens": ["结尾"], "motion": "branch-map", "reason": "分支", "page": 3, "media": null}], "reference": {"composition": "分层", "palette": {"bg": "#123456", "ink": "#ABCDEF", "accent": "#aaaa00", "paper": "#ffffff"}, "scenePlan": [{"id": "scene-1", "motion": "page-turn", "title": "页", "reason": "进入章节", "tokens": ["短语"]}, {"id": "scene-2", "motion": "branch-map", "title": "图", "reason": "分支"}], "frames": [0, 0.4, 0.8, 2.08, 2.48, 2.88]}, "motions": ["type-reveal", "branch-map", "step-route", "split-compare", "page-focus", "keyword-stack", "orbit-detail", "timeline-path", "page-turn", "mask-uncover", "grid-explode", "book-close"]}'
  assert.deepEqual(mixed.requests[2]?.input.messages, [
    { role: 'system', content: prompts[2] },
    {
      role: 'user',
      content: [
        { type: 'text', text: '{"id": "paper", "name": "纸张", "note": "折页", "family": "书"}' },
        { type: 'text', text: user },
      ],
    },
  ])
  assert.equal(out.scenes[0]?.motion, 'grid-explode')
  assert.deepEqual(out.scenes[0]?.tokens, ['短语'])
  const updated = applyDraftPatch(
    { ...out, approved: { option: 1, revision: 2, layoutVersion: 'v', created: 'now' } },
    { styleIds: [] },
  )
  assert.deepEqual(updated.locked?.captions, draft.locked.captions)
  assert.equal(updated.approved, null)
  assert.deepEqual(updated.layouts, [])
  assert.equal(updated.referenceVideo?.versionId, 'av_1')
})

test('无效色板、漏镜、重复动作、非法来源不得生成布局', async () => {
  const bad = fixture([{ palette: { ...palette, ink: '#abc' } }])
  await assert.rejects(bad.run(), { code: 'BOOK_AI_INVALID_OUTPUT' })
  assert.equal(bad.requests.length, 1)
  for (const change of [{ id: 'scene-1' }, { motion: 'page-turn' }, { motion: 'rotate' }, { reason: '' }]) {
    const broken = fixture([
      observation,
      { scenePlan: [plan.scenePlan[0], { ...plan.scenePlan[1], ...change }] },
    ])
    await assert.rejects(broken.run(), { code: 'BOOK_AI_INVALID_OUTPUT' })
  }
  await assert.rejects(fixture([fusion]).run(['other'], false), { code: 'BOOK_AI_INVALID_OUTPUT' })
})
test('第二轮无效回执重试时沿用第一轮幂等键，仅重试失败轮次', async () => {
  const retry = fixture([observation, {}, observation, plan])
  await assert.rejects(retry.run(), { code: 'BOOK_AI_INVALID_OUTPUT' })
  await retry.run()
  const keys = retry.requests.map((x) => x.idempotencyKey)
  assert.equal(keys[0], keys[2])
  assert.notEqual(keys[1], keys[3])
})

test('受控渲染器区分纯风格三种构图，参考片共用一种构图按节点截图', async (t) => {
  const { chromiumPathForTests } = await import('./support/hypit-fixtures.mts')
  const driver = process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
  process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
  t.after(() => {
    if (driver === undefined) delete process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
    else process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = driver
  })
  const previous = process.env.HYPIT_CHROMIUM_PATH
  process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
  t.after(() => {
    if (previous === undefined) delete process.env.HYPIT_CHROMIUM_PATH
    else process.env.HYPIT_CHROMIUM_PATH = previous
  })
  const { BookStudioRenderer } = (await import(
    new URL('../dist/book-studio-renderer.js', import.meta.url).href
  )) as typeof import('../src/book-studio-renderer.ts')
  const renderer = new BookStudioRenderer()
  const { scenes } = await fixture().run()
  const input = {
    scenes,
    frames: 180,
    captions: draft.locked.captions,
    width: 1080,
    height: 1920,
    fps: 30,
    previewFrame: 30,
    colors: palette,
  }
  const stills = await renderer.renderLayoutPreviews(input)
  assert.equal(new Set(stills.map((s) => hash(s.bytes))).size, 3)
  const nodes = await renderer.renderLayoutPreviews({ ...input, previewFrames: [30, 170, 170] })
  assert.equal(hash(nodes[0]!.bytes), hash(stills[0]!.bytes))
  assert.notEqual(hash(nodes[0]!.bytes), hash(nodes[1]!.bytes))
  assert.equal(hash(nodes[1]!.bytes), hash(nodes[2]!.bytes))
  const { parseImageInfo } = await import('../src/frame-image-info.ts')
  const scaled = parseImageInfo(await renderer.resizeReference(nodes[0]!.bytes, 480))
  assert.ok(scaled.ok)
  assert.equal(scaled.info.width, 480)
})

test('图鉴受控样片六帧和原库文本截断边界', async () => {
  const { run, requests, points } = fixture([fusion], true)
  await run(['paper'], false)
  assert.deepEqual(points, [0, 0.4, 0.8, 1.8, 2.2, 2.6])
  const parts = requests[0]!.input.messages[1]!.content
  assert.ok(Array.isArray(parts))
  const metadata =
    '{"id": "paper", "name": "纸张", "note": "折页", "family": "书", "source": "' +
    '书'.repeat(6500) +
    '", "guide": "' +
    '📖'.repeat(6500) +
    '"}'
  assert.deepEqual(parts.slice(0, 13), [
    { type: 'text', text: metadata },
    ...['0.00', '0.40', '0.80', '1.80', '2.20', '2.60'].flatMap((t, i) => [
      { type: 'text', text: 'paper ' + t + 's' },
      {
        type: 'image_asset',
        sample: {
          assetVersionId: 'av_scaled_' + i,
          digest: hash(jpegBytes(400, 224)),
          mediaType: 'image/jpeg',
        },
      },
    ]),
  ])
})

test('沿用工作区授权档案与参数，模型无视觉权限或视频仅两秒时不调用', async () => {
  const normal = fixture()
  await normal.run()
  assert.deepEqual(
    normal.requests.map((r) => r.parameters),
    [{ reasoningEffort: 'medium' }, { reasoningEffort: 'medium' }],
  )
  const denied = fixture()
  denied.runtime.gateway.listCapabilities = () => [{ ...gateway.profile, capabilities: [] }]
  await assert.rejects(denied.run(), { code: 'BOOK_AI_FAILED' })
  assert.deepEqual(denied.requests, [])
  const short = fixture()
  short.runtime.referenceMedia.probe = () => ({ ...probeBase, codedHeight: 1080, durationPts: 600000 })
  await assert.rejects(short.run(), { code: 'INVALID_BOOK_INPUT' })
  assert.deepEqual(short.requests, [])
})

test('模型返回的标题、用途和短语按字符截断，配音文字保持不变', async () => {
  const text = '📖'.repeat(244)
  const result = await fixture([
    observation,
    {
      scenePlan: [
        { ...plan.scenePlan[0], title: text, reason: text, tokens: Array<string>(5).fill(text) },
        plan.scenePlan[1],
      ],
    },
  ]).run()
  assert.equal(result.scenes[0]?.title, '📖'.repeat(22))
  assert.equal(result.scenes[0]?.reason, '📖'.repeat(240))
  assert.deepEqual(result.scenes[0]?.tokens, Array<string>(4).fill('📖'.repeat(20)))
  assert.equal(result.scenes[0]?.text, '正文。')
})

import {
  localFilm,
  syntheticFrames,
  observedColor,
  renderFilm,
} from './support/book-studio-reference-film.mts'
import { writeFileSync } from 'node:fs'
async function plannedFilm(color: string, styled: boolean) {
  const answers: unknown[] = []
  const f = fixture(answers)
  const frames = syntheticFrames(color)
  f.frames.splice(0, 6, ...frames)
  const submit = f.runtime.gateway.forModel().submitInvocation
  f.runtime.gateway.forModel = () => ({
    submitInvocation: (caller: unknown, req: gateway.Request) => {
      const body = JSON.stringify(req.input.messages[1])
      if (!answers.length) {
        answers.push({
          palette: { ...palette, ink: '#192e48', accent: '#9d5800', bg: observedColor(body, frames) },
        })
      } else if (answers.length === 1) answers.push(plan)
      else {
        assert.match(body, /纸张/u)
        answers.push({ ...fusion, palette: (answers[0] as typeof observation).palette })
      }
      return submit(caller, req)
    },
  })
  const out = await f.run(styled ? ['paper'] : [])
  assert.deepEqual(f.points, [0, 0.4, 0.8, 2.08, 2.48, 2.88])
  return renderFilm(out, color, styled, hash)
}
test('合成参考六帧变化与图鉴镜头规划分别改变成片，解码配音保持一致', { timeout: 150000 }, async (t) => {
  await localFilm(t)
  const red = await plannedFilm('red', false)
  const blue = await plannedFilm('blue', false)
  const styled = await plannedFilm('blue', true)
  assert.notEqual(red.frame, blue.frame)
  assert.notEqual(blue.frame, styled.frame)
  assert.equal(red.pcm, blue.pcm)
  assert.equal(styled.pcm, blue.pcm)
  if (process.env.BOOK_FRAME_EVIDENCE)
    writeFileSync(process.env.BOOK_FRAME_EVIDENCE + 'decoded.json', JSON.stringify({ red, blue, styled }))
})

import { mediaFixture, filesForPaper } from './support/book-studio-reference-film.mts'

test('拒绝非百炼和缺文本能力，发布版本改变后不得继续第二轮', async () => {
  for (const patch of [{ provider: 'http' }, { capabilities: ['vision.analyze'] }]) {
    const item = fixture()
    item.runtime.gateway.listCapabilities = () => [{ ...gateway.profile, ...patch }]
    await assert.rejects(item.run(), { code: 'BOOK_AI_FAILED' })
    assert.equal(item.requests.length, 0)
  }
  const changed = fixture()
  changed.runtime.gateway.listCapabilities = () => [
    { ...gateway.profile, configVersion: changed.requests.length ? 2 : 1 },
  ]
  await assert.rejects(changed.run(), { code: 'BOOK_AI_FAILED' })
  assert.equal(changed.requests.length, 1)
})

test('图片摘要错配及单轮六帧合计超限均阻断，不提交模型', async () => {
  for (const patch of [{ sha256: 'a'.repeat(64) }, { byteSize: 1500000 }]) {
    const f = fixture()
    const read = f.runtime.platform.getVersion
    f.runtime.platform.getVersion = async (caller, id) => {
      const v = await read(caller, id)
      return id.startsWith('av_frame_') ? { ...v, ...patch } : v
    }
    await assert.rejects(f.run(), { code: 'BOOK_STYLE_INVALID' })
    assert.equal(f.requests.length, 0)
  }
})

test('CY-011 参考加图鉴保留首帧整数、后五帧时间的浮点写法及原始数值', async () => {
  const mixed = fixture([observation, plan, fusion])
  mixed.runtime.referenceMedia.probe = () => ({ ...probeBase, codedHeight: 1080, durationPts: 3000000 })
  const out = await mixed.run(['paper'])
  const text = gateway.finalUserText(mixed.requests[2]!)
  const times = text.match(/"frames": (\[[^\]]+\])/u)?.[1]
  assert.equal(times, '[0, 0.4, 0.8, 5.2, 5.6000000000000005, 6.0]')
  assert.deepEqual(out.referenceAnalysis?.frames, [0, 0.4, 0.8, 5.2, 5.6000000000000005, 6])
  assert.match(text, /"from": 0, "to": 140/u)
})
