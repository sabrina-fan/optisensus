import assert from 'node:assert/strict'
import test from 'node:test'
import { planRowsFromDetail } from '../lib/narration-tour-form.ts'
import { parseSegments } from '../lib/narration-tour-snapshot-parse.ts'
import { detail, segment } from './support/jm-007-tour-model-fixtures.mts'

test('重新打开带看时，分段补充要求从摘要回到编辑行，旧摘要没有该字段则保持空白', () => {
  const parsed = parseSegments([{ ...segment(), notes: '检验区补充说明' }])
  assert.ok(parsed)
  assert.equal(parsed[0]!.notes, '检验区补充说明')
  const rows = planRowsFromDetail(detail({ segments: parsed }))
  assert.equal(rows[0]!.notes, '检验区补充说明')
  assert.equal(rows[0]!.outfit_mode, 'base')

  const { notes: _notes, ...legacySource } = segment()
  const legacy = parseSegments([legacySource])
  assert.ok(legacy)
  assert.equal(legacy[0]!.notes, '')
  assert.equal(planRowsFromDetail(detail({ segments: legacy }))[0]!.notes, '')
})
