import assert from 'node:assert/strict'
import { test } from 'node:test'
import { creationCatalogStyles } from '../src/book-creation-catalog.ts'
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
