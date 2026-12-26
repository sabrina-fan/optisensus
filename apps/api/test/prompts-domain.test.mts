import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PromptError,
  parseCreateCategoryBody,
  parseCreatePromptBody,
  parseCreateReferenceBody,
  parseListPromptsQuery,
  parsePromptParameters,
  parseSyncCategoryBody,
  parseUpdatePromptBody,
  searchPromptLibrary,
  sha256Text,
  type PromptCategory,
  type PromptEntry,
  type PromptListQuery,
} from '../src/prompts/index.ts'

function errorCode(code: string) {
  return (error: unknown) => error instanceof PromptError && error.code === code
}

function category(overrides: Partial<PromptCategory> & { code: string }): PromptCategory {
  return {
    id: `pct_${overrides.code}`,
    name: overrides.code,
    description: '',
    sourceKind: 'custom',
    sourceUrl: null,
    revision: '',
    enabled: true,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function entry(overrides: Partial<PromptEntry> & { id: string; title: string }): PromptEntry {
  return {
    promptText: `${overrides.title}的提示词正文`,
    categoryCode: 'scene',
    tags: [],
    coverUrl: null,
    sourceKind: 'local',
    externalKey: null,
    locallyEdited: false,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function query(overrides: Partial<PromptListQuery> = {}): PromptListQuery {
  return { tags: [], excludeCategories: [], page: 1, pageSize: 20, ...overrides }
}

function verifyParameterSnapshots(): void {
  const first = parsePromptParameters({
    model: 'synthetic-image-v1',
    aspectRatio: '16:9',
    count: 2,
    nested: { seed: 42, refs: ['a', 'b'] },
  })
  const second = parsePromptParameters({
    nested: { refs: ['a', 'b'], seed: 42 },
    count: 2,
    aspectRatio: '16:9',
    model: 'synthetic-image-v1',
  })
  assert.deepEqual(first.parameters, {
    model: 'synthetic-image-v1',
    aspectRatio: '16:9',
    count: 2,
    nested: { seed: 42, refs: ['a', 'b'] },
  })
  assert.equal(first.parametersHash, second.parametersHash)
  assert.match(first.parametersHash, /^[0-9a-f]{64}$/u)
  assert.equal(sha256Text('湖边公园'), sha256Text('湖边公园'))
  assert.notEqual(sha256Text('湖边公园'), sha256Text('湖边公园 '))
}

function verifyInvalidParameters(): void {
  const cyclic: Record<string, unknown> = { model: 'synthetic-image-v1' }
  cyclic.self = cyclic
  for (const invalid of [null, 'text', 3, [], { count: Number.NaN }, cyclic]) {
    assert.throws(() => parsePromptParameters(invalid), errorCode('INVALID_PROMPT_PARAMETERS'))
  }
}

test('提示词参数快照要求纯对象有限 JSON，规范化摘要与键顺序无关', () => {
  verifyParameterSnapshots()
  verifyInvalidParameters()
})

function searchFixture(): { categories: PromptCategory[]; entries: PromptEntry[] } {
  return {
    categories: [
      category({ code: 'scene' }),
      category({ code: 'style' }),
      category({ code: 'hidden', enabled: false }),
    ],
    entries: [
      entry({
        id: 'prm_1',
        title: '湖边公园清晨',
        promptText: '薄雾与胶片颗粒',
        categoryCode: 'scene',
        tags: ['公园', '湖边'],
        updatedAt: '2026-01-03T00:00:00.000Z',
      }),
      entry({
        id: 'prm_2',
        title: '厚涂油画',
        promptText: '湖边公园的色彩练习',
        categoryCode: 'style',
        tags: ['油画', '湖边'],
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
      entry({
        id: 'prm_3',
        title: '停用分类提示词',
        promptText: '湖边公园',
        categoryCode: 'hidden',
        tags: ['公园'],
        updatedAt: '2026-01-04T00:00:00.000Z',
      }),
    ],
  }
}

function verifySearchFacets(fixture: ReturnType<typeof searchFixture>): void {
  const { entries, categories } = fixture
  const all = searchPromptLibrary({ entries, categories, query: query() })
  assert.equal(all.total, 2)
  assert.deepEqual(
    all.items.map((item) => item.id),
    ['prm_1', 'prm_2'],
  )
  assert.deepEqual(all.categories, ['scene', 'style'])
  assert.deepEqual(all.tags, ['公园', '湖边', '油画'])

  const byKeyword = searchPromptLibrary({ entries, categories, query: query({ keyword: '湖边' }) })
  assert.deepEqual(
    byKeyword.items.map((item) => item.id),
    ['prm_1', 'prm_2'],
  )
  const byBodyOnly = searchPromptLibrary({ entries, categories, query: query({ keyword: '薄雾' }) })
  assert.deepEqual(
    byBodyOnly.items.map((item) => item.id),
    ['prm_1'],
  )
  const byCategory = searchPromptLibrary({ entries, categories, query: query({ category: 'style' }) })
  assert.deepEqual(
    byCategory.items.map((item) => item.id),
    ['prm_2'],
  )
  assert.deepEqual(byCategory.categories, ['scene', 'style'])
  const byTags = searchPromptLibrary({
    entries,
    categories,
    query: query({ tags: ['公园', '油画'] }),
  })
  assert.deepEqual(
    byTags.items.map((item) => item.id),
    ['prm_1', 'prm_2'],
  )
  assert.deepEqual(byTags.tags, ['公园', '湖边', '油画'])
  const excluded = searchPromptLibrary({
    entries,
    categories,
    query: query({ excludeCategories: ['style'] }),
  })
  assert.deepEqual(
    excluded.items.map((item) => item.id),
    ['prm_1'],
  )
  assert.deepEqual(excluded.categories, ['scene'])
  assert.deepEqual(excluded.tags, ['公园', '湖边'])
  const paged = searchPromptLibrary({ entries, categories, query: query({ page: 2, pageSize: 1 }) })
  assert.equal(paged.total, 2)
  assert.equal(paged.page, 2)
  assert.equal(paged.pageSize, 1)
  assert.deepEqual(
    paged.items.map((item) => item.id),
    ['prm_2'],
  )
}

test('分类检索按标题或正文关键字、分类与标签或匹配，标签面不受标签过滤影响', () => {
  verifySearchFacets(searchFixture())
})

test('标签按完整检索结果首次出现排序，乱序输入、同时间、标签过滤和翻页不改变次序', () => {
  const entries = [
    entry({ id: 'b', title: '风景乙', tags: ['湖边', '', '公园'] }),
    entry({ id: 'a', title: '风景甲', tags: ['清晨', '湖边'] }),
    entry({ id: 'c', title: '人像', tags: ['肖像'] }),
    entry({ id: 'z', title: '风景丙', tags: ['雪山', '雾'], updatedAt: '2026-01-02T00:00:00.000Z' }),
  ]
  for (const rows of [entries, entries.toReversed()]) {
    const result = searchPromptLibrary({
      entries: rows,
      categories: [category({ code: 'scene' })],
      query: query({ keyword: '风景', tags: ['湖边'], page: 2, pageSize: 1 }),
    })
    assert.equal(result.total, 2)
    assert.deepEqual(
      result.items.map((item) => item.id),
      ['b'],
    )
    assert.deepEqual(result.tags, ['雪山', '雾', '清晨', '湖边', '公园'])
  }
})

function verifyCategoryInputValidation(): void {
  const categoryBody = parseCreateCategoryBody({
    code: 'scene',
    name: '场景',
    description: '合成场景提示词',
    sourceKind: 'external',
    sourceUrl: 'https://example.test/prompt-source',
  })
  assert.deepEqual(categoryBody, {
    code: 'scene',
    name: '场景',
    description: '合成场景提示词',
    sourceKind: 'external',
    sourceUrl: 'https://example.test/prompt-source',
    enabled: true,
  })
  for (const code of ['', '全部', 'all', 'a b', 'a/b', 'x?y', 'x#y', 'x%y']) {
    assert.throws(() => parseCreateCategoryBody({ code, name: '场景' }), errorCode('INVALID_PROMPT_INPUT'))
  }
  assert.throws(
    () => parseCreateCategoryBody({ code: 'scene', name: '场景', ownerNamespace: 'ns_other' }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
}

function verifyPromptInputValidation(): void {
  const promptBody = parseCreatePromptBody({
    categoryCode: 'scene',
    title: ' 湖边公园 ',
    promptText: '湖边公园，清晨薄雾',
    tags: ['公园', ' 湖边 ', '公园'],
    coverUrl: 'https://example.test/cover.png',
  })
  assert.deepEqual(promptBody, {
    categoryCode: 'scene',
    title: '湖边公园',
    promptText: '湖边公园，清晨薄雾',
    tags: ['公园', '湖边'],
    coverUrl: 'https://example.test/cover.png',
  })
  const invalidBodies: Record<string, unknown>[] = [
    { categoryCode: 'scene', title: '伪造', promptText: 'x', workbench: 'cy' },
    { categoryCode: 'scene', title: '伪造', promptText: '   ' },
    {
      categoryCode: 'scene',
      title: '伪造',
      promptText: 'x',
      tags: Array.from({ length: 33 }, (_, index) => `t${index}`),
    },
    { categoryCode: 'scene', title: '伪造', promptText: 'x', coverUrl: 'javascript:alert(1)' },
  ]
  for (const body of invalidBodies) {
    assert.throws(() => parseCreatePromptBody(body), errorCode('INVALID_PROMPT_INPUT'))
  }
  const update = parseUpdatePromptBody({ expectedVersion: 2, promptText: '新正文', tags: ['新标签'] })
  assert.equal(update.expectedVersion, 2)
  assert.deepEqual(update.changes, { promptText: '新正文', tags: ['新标签'] })
  assert.throws(() => parseUpdatePromptBody({ expectedVersion: 2 }), errorCode('INVALID_PROMPT_INPUT'))
  assert.throws(
    () => parseUpdatePromptBody({ expectedVersion: 0, title: 'x' }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
}

test('提示词与分类输入严格校验并拒绝身份字段篡改', () => {
  verifyCategoryInputValidation()
  verifyPromptInputValidation()
})

function verifyQueryValidation(): void {
  const parsed = parseListPromptsQuery({
    keyword: ' 湖边 ',
    category: '场景',
    tags: ['公园', '湖边'],
    excludeCategories: '隐藏',
    page: '2',
    pageSize: '10',
  })
  assert.deepEqual(parsed, {
    keyword: '湖边',
    category: '场景',
    tags: ['公园', '湖边'],
    excludeCategories: ['隐藏'],
    page: 2,
    pageSize: 10,
  })
  const defaults = parseListPromptsQuery({})
  assert.deepEqual(defaults, { tags: [], excludeCategories: [], page: 1, pageSize: 20 })
  assert.equal(parseListPromptsQuery({ category: '全部' }).category, undefined)
  assert.throws(
    () => parseListPromptsQuery({ ownerNamespace: 'ns_other' }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
  assert.throws(() => parseListPromptsQuery({ page: '0' }), errorCode('INVALID_PROMPT_INPUT'))
  assert.throws(() => parseListPromptsQuery({ pageSize: '101' }), errorCode('INVALID_PROMPT_INPUT'))
}

function verifyReferenceAndSyncValidation(): void {
  assert.throws(
    () => parseCreateReferenceBody({ parameters: ['not-object'] }),
    errorCode('INVALID_PROMPT_PARAMETERS'),
  )
  assert.throws(
    () => parseCreateReferenceBody({ parameters: { model: 'x' }, promptText: '篡改' }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
  assert.deepEqual(parseCreateReferenceBody({ parameters: { model: 'synthetic-image-v1' } }), {
    parameters: { model: 'synthetic-image-v1' },
  })
  const sync = parseSyncCategoryBody({
    baseRevision: null,
    revision: 'r1',
    entries: [{ externalKey: 'ext-1', title: '外部提示词', promptText: '外部来源正文', tags: ['外部'] }],
  })
  assert.equal(sync.baseRevision, '')
  assert.equal(sync.revision, 'r1')
  assert.equal(sync.entries.length, 1)
  assert.equal(sync.entries[0]?.coverUrl, null)
  assert.throws(
    () =>
      parseSyncCategoryBody({
        baseRevision: '',
        revision: 'r1',
        entries: [
          { externalKey: 'dup', title: '一', promptText: '一' },
          { externalKey: 'dup', title: '二', promptText: '二' },
        ],
      }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
  assert.throws(
    () => parseSyncCategoryBody({ baseRevision: '', revision: '', entries: [] }),
    errorCode('INVALID_PROMPT_INPUT'),
  )
}

test('检索查询、外部源同步与生成引用输入校验', () => {
  verifyQueryValidation()
  verifyReferenceAndSyncValidation()
})
