import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CREATION_MODES,
  MAX_CREATION_STYLES,
  creationSourceOf,
  listCreationStyles,
  normalizeCreationRequest,
  remapFollowScenes,
  resolveCreationPlan,
  rhythmFromScenes,
} from '../src/books/creation.ts'
import { BookError } from '../src/books/errors.ts'
import type { StudioDraft, StudioLock, StudioScene } from '../src/books/studio.ts'

const SOURCE_LOCK: StudioLock = {
  scriptHash: 'a'.repeat(64),
  audioHash: 'b'.repeat(64),
  audio: 'av-source',
  duration: 8.4,
  frames: 252,
  fps: 30,
  captions: [
    { from: 0, to: 180, text: '今天天气很好。' },
    { from: 180, to: 252, text: '今天天气很好。' },
  ],
  match: 1,
  revision: 2,
  created: '2026-12-24T00:00:00.000Z',
}

const SOURCE_SCENES: StudioScene[] = [
  {
    id: 'scene-1',
    from: 0,
    to: 180,
    title: '今天天气很好',
    text: '今天天气很好。',
    tokens: ['今天天气很好'],
    motion: 'type-reveal',
    reason: '开场逐字揭示主题',
    page: 4,
    media: null,
  },
  {
    id: 'scene-2',
    from: 180,
    to: 252,
    title: '今天天气很好',
    text: '今天天气很好。',
    tokens: ['今天天气很好'],
    motion: 'book-close',
    reason: '结尾收束到书本',
    page: 5,
    media: null,
  },
]

function sourceCreationOf(): { creation: NonNullable<StudioDraft['exports'][number]['creation']> } {
  return {
    creation: {
      runId: 'run-source',
      mode: 'smart',
      styleId: 'STY-07',
      styleName: '深色知识长文',
      layout: 1,
      layoutName: '深色知识排版',
      reason: '历史匹配',
      seed: 'seed-source',
      rhythm: rhythmFromScenes(SOURCE_SCENES, 252, 30),
      summary: {
        title: '历史合成书',
        styleId: 'STY-07',
        styleName: '深色知识长文',
        layout: 1,
        layoutName: '深色知识排版',
        scenes: 2,
        frames: 252,
        duration: 8.4,
        fps: 30,
        sha256: 'c'.repeat(64),
      },
    },
  }
}

function sourceExportOf(exportId: string, withCreation: boolean): StudioDraft['exports'][number] {
  return {
    id: exportId,
    file: 'film.mp4',
    srt: 'film.srt',
    source: 'av-source',
    project: 'project.zip',
    created: '2026-12-24T00:00:00.000Z',
    revision: 2,
    sha256: 'c'.repeat(64),
    motionCheck: { unique: 2, scenes: 2, palette: 1 },
    filmVersionId: 'film-version',
    srtVersionId: 'srt-version',
    zipVersionId: 'zip-version',
    srtSha256: 'd'.repeat(64),
    zipSha256: 'e'.repeat(64),
    duration: 8.4,
    frames: 252,
    width: 1080,
    height: 1920,
    fps: 30,
    ...(withCreation ? sourceCreationOf() : {}),
  }
}

function draftWithSource(exportId = 'hist-1', withCreation = true): StudioDraft {
  return {
    id: '0123456789abcdef',
    ideaId: 'fedcba9876543210',
    title: '历史合成书',
    category: 'pages',
    script: '今天天气很好。今天天气很好。',
    pageRefs: [4, 5],
    referenceIds: [],
    adaptation: '合成',
    tags: [],
    generator: '本地',
    date: '2026-12-24',
    created: '2026-12-24T00:00:00.000Z',
    revision: 2,
    stage: 'done',
    audio: {
      id: 'audio-1',
      versionId: 'av-source',
      sha256: 'b'.repeat(64),
      byteSize: 100,
      contentType: 'audio/wav',
      fileName: 'source.wav',
      duration: 8.4,
      created: '2026-12-24T00:00:00.000Z',
    },
    locked: SOURCE_LOCK,
    layoutVersion: 'layout-1',
    scenes: SOURCE_SCENES,
    layouts: [],
    approved: null,
    exports: [sourceExportOf(exportId, withCreation)],
    styleIds: [],
    referenceVideo: null,
    alignmentNotice: null,
  }
}

function normalized(raw: Record<string, unknown>) {
  return normalizeCreationRequest(raw)
}

function bookErrorCode(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof BookError, `预期 BookError，实际 ${String(error)}`)
    return error.code
  }
  assert.fail('预期抛出 BookError')
}

test('CY-012 领域：五种模式保留 30 款内置风格与三个预览槽，另有四款图书原生风格', () => {
  assert.deepEqual(
    CREATION_MODES.map((mode) => mode.id),
    ['smart', 'random', 'pick', 'follow', 'free'],
  )
  assert.ok(CREATION_MODES.every((mode) => mode.label.length > 0 && mode.description.length > 0))
  const styles = listCreationStyles()
  assert.equal(styles.filter((style) => style.id.startsWith('STY-')).length, 30)
  assert.equal(styles.length, 34)
  assert.equal(new Set(styles.map((style) => style.id)).size, 34)
  assert.equal(new Set(styles.map((style) => style.layout)).size, 3)
  assert.ok(styles.every((style) => style.id.length > 0 && style.name.length > 0 && style.tags.length > 0))
})

test('CY-012 领域：指定风格校验 1～30 边界、重复与未知风格', () => {
  const styles = listCreationStyles()
  const one = normalized({ mode: 'pick', styleIds: [styles[0]!.id] })
  const planOne = resolveCreationPlan({ request: one, seedSource: 'book-a:draft-a' })
  assert.equal(planOne.styleId, styles[0]!.id)

  const thirty = normalized({ mode: 'pick', styleIds: styles.slice(0, 30).map((style) => style.id) })
  const planThirty = resolveCreationPlan({ request: thirty, seedSource: 'book-a:draft-a' })
  assert.ok(thirty.styleIds?.includes(planThirty.styleId))

  assert.equal(
    bookErrorCode(() => normalized({ mode: 'pick', styleIds: [] })),
    'BOOK_CREATION_STYLE_INVALID',
  )
  const thirtyOne = styles.slice(0, 31).map((style) => style.id)
  assert.equal(
    bookErrorCode(() => normalized({ mode: 'pick', styleIds: thirtyOne })),
    'BOOK_CREATION_STYLE_INVALID',
  )
  assert.equal(
    bookErrorCode(() => normalized({ mode: 'pick', styleIds: [styles[0]!.id, styles[0]!.id] })),
    'BOOK_CREATION_STYLE_INVALID',
  )
  const unknown = normalized({ mode: 'pick', styleIds: ['STY-UNKNOWN'] })
  assert.equal(
    bookErrorCode(() => resolveCreationPlan({ request: unknown, seedSource: 'seed' })),
    'BOOK_CREATION_STYLE_INVALID',
  )
  assert.equal(
    bookErrorCode(() => normalized({ mode: 'unknown' })),
    'BOOK_CREATION_MODE_INVALID',
  )
  assert.equal(MAX_CREATION_STYLES, 30)
})

test('CY-012 领域：指定风格单条确定性匹配、批量按选择顺序轮换并保留原值', () => {
  const styles = listCreationStyles()
  const ids = [styles[4]!.id, styles[11]!.id, styles[22]!.id]
  const raw = { mode: 'pick', styleIds: [...ids], batchId: 'batch-a', batchIndex: 1 }
  const request = normalized(raw)
  const plan = resolveCreationPlan({ request, seedSource: 'book:draft' })
  assert.deepEqual(plan.request, raw)
  assert.equal(plan.styleId, ids[0])
  assert.equal(plan.batchId, 'batch-a')
  assert.equal(plan.batchIndex, 1)
  for (let index = 1; index <= 4; index += 1) {
    const item = normalized({ ...raw, batchIndex: index })
    const picked = resolveCreationPlan({ request: item, seedSource: 'book:draft' })
    assert.equal(picked.styleId, ids[(index - 1) % ids.length], `batchIndex=${index}`)
    assert.deepEqual(picked.request, { ...raw, batchIndex: index })
  }
  const singleRaw = { mode: 'pick', styleIds: [...ids] }
  const repeated = resolveCreationPlan({
    request: normalized(singleRaw),
    seedSource: 'book:draft',
  })
  const again = resolveCreationPlan({
    request: normalized(singleRaw),
    seedSource: 'book:draft',
  })
  assert.deepEqual(repeated, again)
  assert.ok(ids.includes(repeated.styleId))
})

test('CY-012 领域：智能匹配与全库随机可复现、计入历史与批量使用并保留原值', () => {
  const styles = listCreationStyles()
  const smartRaw = { mode: 'smart' }
  const smartInput = {
    request: normalized(smartRaw),
    seedSource: 'book-1:draft-1',
    contextText: '深色知识长文 书摘 观点',
    history: [{ styleId: styles[0]!.id }, { styleId: styles[0]!.id }],
    batchUsed: [styles[1]!.id],
  }
  const first = resolveCreationPlan(smartInput)
  const second = resolveCreationPlan(smartInput)
  assert.deepEqual(first, second)
  assert.deepEqual(first.request, smartRaw)
  assert.match(first.seed, /^[0-9a-f]{16}$/u)
  assert.ok(first.ranking && first.ranking.length === 34)
  assert.notEqual(first.styleId, styles[0]!.id, '高频使用风格应被降权')
  assert.notEqual(first.styleId, styles[1]!.id, '同批已用风格应被降权')

  const randomRaw = { mode: 'random' }
  const randomInput = {
    request: normalized(randomRaw),
    seedSource: 'book-1:draft-1',
    batchUsed: [styles[2]!.id],
  }
  const randomFirst = resolveCreationPlan(randomInput)
  const randomSecond = resolveCreationPlan(randomInput)
  assert.deepEqual(randomFirst, randomSecond)
  assert.deepEqual(randomFirst.request, randomRaw)
  assert.notEqual(randomFirst.styleId, styles[2]!.id)
  assert.ok(styles.some((style) => style.id === randomFirst.styleId))
  const anotherSeed = resolveCreationPlan({ ...randomInput, seedSource: 'book-2:draft-9' })
  assert.equal(anotherSeed.request.mode, 'random')
})

test('CY-012 领域：爆款延续只接受同一本书历史片，沿用版式与切镜节奏并复用切点', () => {
  const drafts = [draftWithSource('hist-1')]
  const found = creationSourceOf(drafts, 'hist-1')
  assert.equal(found.ok, true)
  if (!found.ok) return
  assert.equal(found.source.styleId, 'STY-07')
  assert.equal(found.source.layout, 1)
  assert.equal(found.source.rhythm.length, 2)

  const raw = { mode: 'follow', sourceExportId: 'hist-1' }
  const plan = resolveCreationPlan({
    request: normalized(raw),
    seedSource: 'book:draft-new',
    source: found.source,
  })
  assert.equal(plan.styleId, 'STY-07')
  assert.equal(plan.styleName, '深色知识长文')
  assert.equal(plan.layout, 1)
  assert.equal(plan.layoutName, '深色知识排版')
  assert.deepEqual(plan.source, found.source)
  assert.deepEqual(plan.request, raw)
  assert.match(plan.reason, /历史|延续/u)

  const remapped = remapFollowScenes(found.source, SOURCE_LOCK, [4, 5])
  assert.equal(remapped.length, 2)
  assert.deepEqual(
    remapped.map((scene) => [scene.from, scene.to]),
    [
      [0, 180],
      [180, 252],
    ],
  )
  assert.deepEqual(
    remapped.map((scene) => scene.motion),
    ['type-reveal', 'book-close'],
  )
  assert.deepEqual(
    remapped.map((scene) => scene.page),
    [4, 5],
  )
})

test('CY-012 领域：爆款延续跟随新配音字幕与切点吸附并拒绝缺失来源', () => {
  const drafts = [draftWithSource('hist-1')]
  const found = creationSourceOf(drafts, 'hist-1')
  assert.equal(found.ok, true)
  if (!found.ok) return
  const raw = { mode: 'follow', sourceExportId: 'hist-1' }

  const longerLock: StudioLock = {
    ...SOURCE_LOCK,
    frames: 300,
    duration: 10,
    captions: [
      { from: 0, to: 120, text: '第一段新配音。' },
      { from: 200, to: 300, text: '第二段新配音。' },
    ],
  }
  const snapSource = {
    ...found.source,
    rhythm: [
      { fraction: 0, durationSeconds: 3.8, kind: 'type-reveal' },
      { fraction: 190 / 300, durationSeconds: 3.6, kind: 'book-close' },
    ],
  }
  const snapped = remapFollowScenes(snapSource, longerLock, [4, 6])
  assert.equal(snapped.length, 2)
  assert.deepEqual(
    snapped.map((scene) => [scene.from, scene.to]),
    [
      [0, 200],
      [200, 300],
    ],
    '切点应吸附到容差内的真实字幕起点',
  )
  assert.deepEqual(
    snapped.map((scene) => scene.page),
    [4, 6],
  )
  assert.equal(
    bookErrorCode(() =>
      resolveCreationPlan({
        request: normalized(raw),
        seedSource: 'x',
      }),
    ),
    'BOOK_CREATION_SOURCE_UNAVAILABLE',
  )
  assert.equal(
    bookErrorCode(() => normalized({ mode: 'follow' })),
    'BOOK_CREATION_SOURCE_INVALID',
  )
})

test('CY-012 领域：历史成片缺失或来源不可用时明确提示且不伪造', () => {
  const missing = creationSourceOf([draftWithSource('hist-1')], 'other-book-export')
  assert.equal(missing.ok, false)
  if (!missing.ok) {
    assert.equal(missing.code, 'BOOK_CREATION_SOURCE_INVALID')
    assert.match(missing.message, /本书|历史成片/u)
  }
  const legacy = creationSourceOf([draftWithSource('legacy-1', false)], 'legacy-1')
  assert.equal(legacy.ok, false)
  if (!legacy.ok) {
    assert.equal(legacy.code, 'BOOK_CREATION_SOURCE_UNAVAILABLE')
    assert.match(legacy.message, /无法延续|不可用|缺少/u)
  }
})

test('CY-012 指定单条优先同书少用风格，其次按文案匹配，批量仍按用户顺序', () => {
  const styles = listCreationStyles().slice(0, 2)
  const ids = styles.map((style) => style.id)
  const request = normalized({ mode: 'pick', styleIds: ids })
  for (const style of styles) {
    const input = { request, styles, seedSource: 'same', contextText: style.name }
    assert.equal(resolveCreationPlan(input).styleId, style.id)
    assert.notEqual(resolveCreationPlan({ ...input, history: [{ styleId: style.id }] }).styleId, style.id)
  }
})

test('CY-012 随机与智能批量优先未用版式，版式耗尽后优先未用风格', () => {
  const styles = listCreationStyles().slice(0, 3)
  const duplicate = { ...styles[0]!, id: 'same-family' }
  for (const mode of ['smart', 'random']) {
    const input = {
      request: normalized({ mode }),
      seedSource: 'layout',
      styles: [...styles, duplicate],
      contextText: duplicate.name,
    }
    const first = resolveCreationPlan({ ...input, batchUsed: [styles[0]!.id, styles[1]!.id] })
    assert.equal(first.styleId, styles[2]!.id)
    assert.equal(first.ranking?.[0]?.styleId, first.styleId)
    assert.equal(resolveCreationPlan({ ...input, batchUsed: styles.map((s) => s.id) }).styleId, duplicate.id)
  }
})

test('CY-012 创作版式独立于三个预览槽，延续保留成片版式名', () => {
  const styles = listCreationStyles()
  const draft = draftWithSource('hist-1')
  draft.exports[0]!.creation!.layoutName = '档案索引'
  const lookup = creationSourceOf([draft], 'hist-1')
  assert.ok(lookup.ok)
  assert.equal(lookup.source.layoutName, '档案索引')
  assert.equal(new Set(styles.map((s) => s.layoutName)).size, 20)
})

test('CY-012 四种原生风格按稳定编号指定，不占用原有 STY 编号', () => {
  for (const [id, layoutName] of Object.entries({
    'BOOK-LEDGER': '成本小票',
    'BOOK-PRISM': '摄影取景器',
    'BOOK-PAPER': '手写批注',
    'BOOK-STRIDE': '问答气泡',
  })) {
    const plan = resolveCreationPlan({
      request: normalized({ mode: 'pick', styleIds: [id] }),
      seedSource: 'book',
    })
    assert.equal(plan.styleId, id)
    assert.equal(plan.layoutName, layoutName)
  }
})
