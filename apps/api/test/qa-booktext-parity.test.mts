import { parseCreationBatchBody } from '../src/books/creation-api.ts'
import { normalizeCreationRequest } from '../src/books/creation-request.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localIdeas, validateAiIdeas } from '../src/books/studio.ts'

// CY-Studio book_studio.py:24,459–465,482–492
test('CY-011 基础稿避开页眉，32码点不拆扩展字，按中国日期跨日', () => {
  const title = '实操步骤' + '甲'.repeat(27) + '𠀀'
  const text = ['AI 宠物经济 页眉', '第 一节 章节标题', title + '尾', '乙'.repeat(240)].join('\n')
  const pages = [1, 2, 3, 4].map((page) => ({ page, text }))
  const [idea] = localIdeas('合成图书', pages, new Date('2026-01-01T16:00Z'))
  assert.equal(idea?.title, title)
  assert.equal(idea?.date, '2026-01-02')
  assert.equal(localIdeas('合成图书', pages, new Date('2026-01-01T15:59Z'))[0]?.date, '2026-01-01')
  const fallback = '实操步骤\n' + '正文\n'.repeat(90)
  assert.equal(
    localIdeas(
      '合成图书',
      pages.map((p) => ({ ...p, text: fallback })),
    )[0]?.title,
    '实操步骤 正文 正文 正文 正文 正文 正文 正文',
  )
})
test('CY-011 模型选题原样保留标题空白和超过120字的正文标题', () => {
  const title = '  ' + '甲'.repeat(120) + '𠀀 '
  const item = { title, category: 'mixed', script: '乙'.repeat(80), pageRefs: [4] }
  const parsed = validateAiIdeas(JSON.stringify({ ideas: [item, item, item] }), new Set([4]), new Set())
  assert.ok(parsed.ok)
  assert.equal(parsed.value[0]?.title, title)
})

test('CY-012/015 自由要求默认空，原请求区分未填写、空串和显式无效值', () => {
  const base = { mode: 'free', profileKey: 'free-default' }
  const omitted = normalizeCreationRequest(base)
  assert.equal(omitted.brief, '')
  assert.deepEqual(omitted.original, base)
  const explicit = { ...base, brief: '' }
  assert.deepEqual(normalizeCreationRequest(explicit).original, explicit)
  const items = [base, explicit].map((row) => ({ ...row, draftId: 'draft' }))
  assert.deepEqual(
    parseCreationBatchBody({ batchId: 'empty', items }).items.map((item) => item.request.brief),
    ['', ''],
  )
  for (const brief of [null, 0, false, '\u0000', '甲'.repeat(501)])
    assert.throws(() => normalizeCreationRequest({ ...base, brief }), { code: 'BOOK_CREATION_BRIEF_INVALID' })
})

test('CY-011 基础稿从正文按行和标点选前四句，去图号和空白，长度按码点', () => {
  const selected = ['甲'.repeat(18) + '；', '乙'.repeat(20), '𠀀'.repeat(80) + ';', '丙'.repeat(22) + '。']
  const text = [
    '实操步骤示范方法',
    '第一节' + '跳'.repeat(30),
    '短'.repeat(18),
    '甲'.repeat(9) + ' 图 1−2 ' + '甲'.repeat(9) + '；' + '乙'.repeat(20),
    '𠀀'.repeat(80) + ';' + '丙'.repeat(22) + '。',
    '丁'.repeat(30),
    '戊'.repeat(160),
  ].join('\n')
  const pages = [1, 2, 3, 4].map((page) => ({ page, text }))
  const [idea] = localIdeas('新书', pages)
  assert.equal(
    idea?.script,
    '准备做这方面的内容，可以先想清楚一个问题：实操步骤示范方法。' +
      selected.join('') +
      '《新书》里有对应的讲解。你可以先点开商品详情看看目录，找到自己现在最需要解决的那一步。',
  )
})

test('CY-011 摘录第 350 个码点为扩展字时保留整个字，空白标题不能进入草稿', () => {
  const first = '甲'.repeat(130)
  const text = ['实操步骤示范方法', first, first, '𠀀'.repeat(110)].join('\n')
  const [idea] = localIdeas(
    '书',
    [1, 2, 3, 4].map((page) => ({ page, text })),
  )
  assert.ok(idea?.script.includes(first + first + '𠀀'.repeat(90) + '《书》'))
  const item = { title: ' \t', category: 'mixed', script: '乙'.repeat(80), pageRefs: [4] }
  assert.equal(
    validateAiIdeas(JSON.stringify({ ideas: [item, item, item] }), new Set([4]), new Set()).ok,
    false,
  )
})
