import { stagedSuites } from './impact.mts'
import { checklist } from './feature-actions.mts'
import actions from './feature-actions.json' with { type: 'json' }
import { expect, test } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  const rows = checklist()
  expect(new Set(rows.map((row) => row.split('\t')[0])).size).toBe(49)
  for (const [id, expected] of Object.entries(actions)) {
    expect(rows.filter((row) => row.startsWith(id + '\t')).map((row) => row.split('\t')[2])).toEqual(expected)
  }
  expect(() => checklist({ ...actions, 'JM-015': [] })).toThrow('JM-015')
})

test('允许单个完整动作，保留所有现有动作', () => {
  expect(
    checklist({ ...actions, 'JM-015': ['仅恢复归档'] }).filter((row) => row.startsWith('JM-015\t')),
  ).toHaveLength(1)
})

test('相同测试只改标题可继续，跳过或删除仍阻断', ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'defect-rename-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const [entry] = JSON.parse(readFileSync('tools/dev/defects.json', 'utf8')) as Parameters<
    typeof checkDefects
  >[0]
  const fixture = {
    ...entry!,
    anchor: '原题',
    test: 'platform/case.mts',
    caseDigest: '78198c2bdc73d03fa5721264adf8a221622d910843ef620c14f8d6ff244c578c',
  }
  const renamed = "test('新标题', () => expect(saved).toBe(input))"
  const check = (source: string) => {
    writeFileSync(join(dir, 'case.mts'), source)
    checkDefects([fixture], dir)
  }
  check(renamed)
  expect(() => check(renamed.replaceAll('test(', 'test.skip('))).toThrow('用例已失效')
  expect(() => check("// test('原题', () => {})")).toThrow('用例已失效')
  expect(() => check(renamed.replace('saved', 'stale'))).toThrow('用例已失效')
})

test('提交快检只选有关套件，保留被删除用例和多范围变动', () => {
  const index = 'tools/dev/defect-index.test.mts'
  const release = 'tools/dev/release-evidence.test.mts'
  expect(stagedSuites(['apps/web/app/page.tsx', 'docs/notes.md'])).toEqual([])
  expect(stagedSuites(['apps/api/test/support/project-intent-http.mts'])).toEqual([index])
  expect(stagedSuites(['tools/dev/release-evidence.mts'])).toEqual([release])
  expect(stagedSuites(['.scratch/delivery/evidence/QA-PARITY.md', 'tools/dev/release.mts'])).toEqual([
    index,
    release,
  ])
  expect(stagedSuites(['tools/dev/quality.mts'])).toEqual([index, release])
})
