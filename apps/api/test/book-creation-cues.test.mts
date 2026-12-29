import assert from 'node:assert/strict'
import { test } from 'node:test'
import { creationCatalogStyles, requirePlannedStyle } from '../src/book-creation-catalog.ts'
import type { BookStudioRuntime, ServiceScope } from '../src/book-studio-runtime.ts'
import { planBookCues, verifyBookCues } from '../src/book-studio-cues.ts'
import type { StudioScene } from '../src/books/studio-types.ts'

const scope = { workbench: 'cy', workspaceId: 'w', ownerNamespace: 'owner', userId: 'staff' } as ServiceScope
const split = 'HAT9-FX-pros_cons'
function effect(sourceKey = split, fields: Record<string, unknown> = {}) {
  return {
    sourceKey,
    title: '合成对照',
    payload: {
      library: 'hat9',
      kind: 'effect',
      family: '对照',
      note: '测试',
      attachments: { guide: ['a'.repeat(64)] },
      ...fields,
    },
  }
}
function runtime(rows: ReturnType<typeof effect>[]) {
  return {
    bundles: {
      sharedCyStyles: async (s: ServiceScope) => {
        assert.equal(s, scope)
        return rows
      },
    },
    gallery: { store: async () => ({ listEntries: async () => [] }) },
    templates: { store: async () => ({ list: async () => [] }) },
  } as unknown as BookStudioRuntime
}
test('在架效果独立计数，拒绝错库、未知键、缺依据、禁用及过期项', async () => {
  const rows = [
    effect(),
    effect(),
    effect('HAT9-FX-unknown'),
    effect('SHOTCRAFT-CardStack'),
    effect('HAT9-FX-burst', { attachments: {} }),
    effect('HAT9-FX-mask_up', { codexStyle: false }),
    effect('HAT9-FX-stomp', {
      authorization: { status: 'authorized', scope: '合成', licenseId: 'old', expiresAt: '2020-01-01' },
    }),
  ]
  const result = await creationCatalogStyles(runtime(rows), scope)
  assert.equal(result.effectCount, 1)
  assert.deepEqual(result.automatic, (await creationCatalogStyles(runtime([]), scope)).automatic)
  assert(!result.styles.some((item) => item.id === split))
})

function scene(text: string, overrides: Partial<StudioScene> = {}): StudioScene {
  return {
    id: 'shot',
    from: 0,
    to: 19,
    motion: 'split-compare',
    title: text,
    text,
    page: 1,
    tokens: [],
    media: null,
    reason: '',
    ...overrides,
  }
}

test('逐镜选择保留主动态，短镜、证据、空文和收尾留白，复播稳定，撤回后拒绝旧镜头', async () => {
  const rows = [effect(), effect('SHOTCRAFT-ComicPanelSplit', { library: 'shotcraft' })]
  const shots = [
    scene('对比', { to: 18 }),
    scene('两种方法'),
    scene('对比'),
    scene('对比', { motion: 'page-focus' }),
    scene(' '),
    scene('对比', { motion: 'book-close' }),
  ]
  const planned = await planBookCues(runtime(rows), scope, shots, 'audio')
  assert.deepEqual(
    planned.map((s) => s.motionCue?.kind),
    [undefined, 'split', 'split', undefined, undefined, undefined],
  )
  assert.notEqual(planned[1]?.motionCue?.id, planned[2]?.motionCue?.id)
  assert.deepEqual(
    planned.map((s) => ({ ...s, motionCue: null })),
    shots.map((s) => ({ ...s, motionCue: null })),
  )
  assert.deepEqual(await planBookCues(runtime(rows.reverse()), scope, shots, 'audio'), planned)
  await verifyBookCues(runtime(rows), scope, planned)
  await assert.rejects(verifyBookCues(runtime([]), scope, planned), { code: 'BOOK_STYLE_INVALID' })
  assert.deepEqual(await planBookCues(runtime([]), scope, planned, 'audio'), shots)
})

test('非 AI 文案禁用打字，否定与收益语义禁用印章', async () => {
  const rows = [effect('HAT9-FX-typewriter'), effect('HAT9-FX-stomp')]
  const shots = ['这本书', '不保证收益', '读这本书', '用AI生成文案', '下一页'].map((text) =>
    scene(text, { motion: 'type-reveal' }),
  )
  const result = await planBookCues(runtime(rows), scope, shots, 'audio')
  assert.deepEqual(
    result.map((s) => s.motionCue?.kind),
    ['stamp', undefined, 'stamp', 'type', undefined],
  )
})

test('重复命中按镜计次，导出名称与编号按首次出现去重', async () => {
  const shots = await planBookCues(
    runtime([effect()]),
    scope,
    [scene('对比'), scene('两种'), scene('结束')],
    'a',
  )
  const { cueUsage } = await import('../src/books/creation-cues.ts')
  assert.deepEqual(cueUsage(shots), { motionCount: 2, motionIds: [split], motionNames: ['合成对照'] })
})

function published(sourceKey: string, title: string, fields: Record<string, unknown> = {}) {
  return {
    ...effect(sourceKey, {
      kind: 'style',
      family: '讲解',
      referenceAllowed: true,
      previewSource: 'source',
      ...fields,
    }),
    title,
  }
}

test('随包按公开语义选版，注明共用、回退和参考限制，已匹配版式优先', async () => {
  const rows = [
    published('NEW-A', '深蓝夜', { previewSource: 'adapted' }),
    published('NEW-B', '扁平矢量科普'),
    published('NEW-C', '工程蓝图'),
    published('NEW-D', '漫画分镜页'),
    published('NEW-E', '合成', { referenceAllowed: false }),
    published('NEW-F', '合成', { family: '漫画', previewSource: 'unknown' }),
    published('NEW-G', '合成', { note: '胶片' }),
    published('NEW-H', '深蓝夜', { family: '工程', codexStyle: false }),
  ]
  const { styles } = await creationCatalogStyles(runtime(rows), scope)
  const items = styles.filter((s) => s.id.startsWith('NEW-'))
  assert.deepEqual(
    items.map((s) => [s.layout, s.layoutName]),
    [
      [1, '电影胶片'],
      [2, '问答气泡'],
      [1, '蓝图制图'],
      [2, '漫画分镜'],
      [0, '极简留白'],
      [2, '漫画分镜'],
      [1, '电影胶片'],
    ],
  )
  assert.deepEqual(
    items.map((s) => s.adaptation?.basis),
    ['name', 'name', 'name', 'name', 'fallback', 'family', 'note'],
  )
  assert.deepEqual(
    items.map((s) => s.adaptation?.referenceAllowed),
    [false, true, true, true, false, false, true],
  )
  assert.equal(items[0]?.adaptation?.sharedCount, items[6]?.adaptation?.sharedCount)
  assert.ok((items[0]?.adaptation?.sharedCount ?? 0) >= 2)
})

test('旧批次留白可原样补交，当前错版、改名、下架和撤权均拦截', async () => {
  const rows = [published('NEW-A', '深蓝夜')]
  let granted = true
  const service = Object.assign(runtime(rows), {
    access: {
      store: async () => ({
        membershipFor: async () => ({ grants: { cy: 'admin' } }),
        entitlementFor: async () => (granted ? { id: 'cy', ownerNamespace: scope.ownerNamespace } : null),
      }),
    },
  })
  const { resolveCreationPlan } = await import('../src/books/creation.ts')
  const { styles } = await creationCatalogStyles(service, scope)
  const plan = resolveCreationPlan({
    styles,
    request: { mode: 'pick', styleIds: ['NEW-A'], original: {} },
    seedSource: 'draft',
  })
  const old = { ...plan, layout: 0 as const, layoutName: '极简留白' }
  await requirePlannedStyle(service, scope, plan)
  await requirePlannedStyle(service, scope, old)
  assert.equal(old.layout, 0)
  const invalid = { code: 'BOOK_CREATION_STYLE_INVALID' }
  await assert.rejects(requirePlannedStyle(service, scope, { ...old, layout: 2 }), invalid)
  await assert.rejects(requirePlannedStyle(service, scope, { ...old, styleName: '改名' }), invalid)
  rows[0] = published('NEW-A', '深蓝夜', { family: '工程' })
  await assert.rejects(requirePlannedStyle(service, scope, old), invalid)
  rows.pop()
  await assert.rejects(requirePlannedStyle(service, scope, old), invalid)
  granted = false
  await assert.rejects(requirePlannedStyle(service, scope, old), { code: 'BOOK_WORKBENCH_FORBIDDEN' })
})

test('交付工程按镜保留正文引用和实际画面页，未提供页槽的旧格式仍可读', async () => {
  const { exportBundle } = (await import(
    new URL('../dist/book-studio-finalize-support.js', import.meta.url).href
  )) as typeof import('../src/book-studio-finalize-support.ts')
  const { draftWithSource } = await import('./book-studio-source-fixture.mts')
  const { readZipEntries } = await import('./support/popost-fixtures.mts')
  const { PALETTES } = await import('../src/books/studio-constants.ts')
  const draft = { ...draftWithSource(), category: 'mixed' as const }
  const slots = [
    { page: 4, full: false },
    { page: 2, full: false },
  ]
  function manifest(pages?: typeof slots) {
    const { zipBytes } = exportBundle(draft, 'book', PALETTES[1]!, Buffer.from('audio'), pages)
    return JSON.parse(readZipEntries(zipBytes).get('data.json')!.toString()) as Record<string, unknown>
  }
  const legacy = manifest()
  assert.ok(!Object.hasOwn(legacy, 'pageSlots'))
  assert.deepEqual(legacy.scenes, draft.scenes)
  assert.deepEqual(manifest(slots), { ...legacy, pageSlots: slots })
})
