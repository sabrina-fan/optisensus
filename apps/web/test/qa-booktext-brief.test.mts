import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCreationRequest } from '../app/workbench/[workbench]/projects/[projectId]/books/studio-creation-model.ts'
test('CY-012/015 空要求使用自由模式，仍须选择可用档案', () => {
  const form = {
    mode: 'free' as const,
    styleIds: [],
    sourceExportId: '',
    brief: '',
    profileKey: 'free-default',
  }
  assert.deepEqual(buildCreationRequest(form, 30), {
    ok: true,
    request: { mode: 'free', brief: '', profileKey: 'free-default' },
  })
  assert.equal(buildCreationRequest({ ...form, profileKey: '' }, 30).ok, false)
})
