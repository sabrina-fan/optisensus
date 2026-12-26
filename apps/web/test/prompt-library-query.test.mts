import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildPromptListQuery,
  promptCategoryDraftOnCatalogRefresh,
  promptPageWindow,
} from '../app/workbench/prompts/prompt-panel-utils.ts'

test('提示词检索请求带上页码，超过一页时可以进入下一页', () => {
  const query = buildPromptListQuery({ keyword: ' 湖边 ', category: 'scene', tags: ['公园', '湖边'] }, 2)
  assert.equal(query.keyword, '湖边')
  assert.equal(query.category, 'scene')
  assert.deepEqual(query.tags, ['公园', '湖边'])
  assert.equal(query.page, 2)
  assert.equal(query.pageSize, 20)

  const first = promptPageWindow(1, 21, 20)
  assert.equal(first.page, 1)
  assert.equal(first.pageCount, 2)
  assert.equal(first.hasPrevious, false)
  assert.equal(first.hasNext, true)
  const second = promptPageWindow(2, 21, 20)
  assert.equal(second.hasPrevious, true)
  assert.equal(second.hasNext, false)
  assert.equal(promptPageWindow(5, 21, 20).page, 2)
  assert.equal(promptPageWindow(1, 20, 20).hasNext, false)
})

test('编辑中的分类选择在分类目录刷新后保留，新建表单才使用默认分类', () => {
  assert.equal(promptCategoryDraftOnCatalogRefresh(true, 'portrait', 'scene'), 'portrait')
  assert.equal(promptCategoryDraftOnCatalogRefresh(false, 'portrait', 'scene'), 'portrait')
  assert.equal(promptCategoryDraftOnCatalogRefresh(false, '', 'scene'), 'scene')
})
