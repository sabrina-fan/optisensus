import { checklist } from './feature-actions.mts'
import actions from './feature-actions.json' with { type: 'json' }
import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkDefects, checkIndex } from './defect-index.mts'
import { assertFieldReplay } from '../../apps/web/test/support/field-replay.mts'

test('缺陷登记拒绝重复、失效用例和无法复验的人工豁免', () => {
  checkIndex()
  const entries = JSON.parse(readFileSync('tools/dev/defects.json', 'utf8')) as Parameters<
    typeof checkDefects
  >[0]
  const entry = entries[0]!
  expect(() => checkDefects([entry, entry])).toThrow('编号重复')
  expect(() => checkDefects([{ ...entry, anchor: '失效标题' }])).toThrow('用例已失效')
  const manual = { ...entry, test: '', reason: '需实机' }
  expect(() => checkDefects([manual])).toThrow('人工复验')
  checkDefects([{ ...manual, steps: '断网后重开', expected: '原单仅查一次' }])
})

test('重开和下发均保留显式清空，拒绝旧值回填与相同对照', () => {
  assertFieldReplay('旧稿', '', { saved: '', reopened: '', execution: '' })
  expect(() => assertFieldReplay('旧稿', '', { saved: '', execution: '旧稿' })).toThrow('execution')
  expect(() => assertFieldReplay('', '', { saved: '' })).toThrow('新旧值')
})

test('三台动作逐项关联入口和证据，清空一个功能的动作阻断', () => {
  expect(checklist().length).toBeGreaterThanOrEqual(98)
  expect(() => checklist({ ...actions, 'JM-015': [] })).toThrow('JM-015')
})
