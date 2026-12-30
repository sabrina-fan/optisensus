import assert from 'node:assert/strict'
import test from 'node:test'
import { validateReferenceInput } from '../lib/reference-entry-input.ts'

const entry = {
  requestId: 'request.1',
  referenceId: 'ref_1',
  title: '灯光',
  sourceLabel: '现场记录',
  collectedAt: '2026-12-16T00:30:00Z',
  usage: '选题参考',
  summary: '从远景进入',
  text: '原始笔记',
}
test('SH-REF-ENTRY 手工资料与批导共享校验，拒绝伪造授权、非法日期和公开路径', () => {
  assert.equal(validateReferenceInput(entry), null)
  for (const patch of [
    { text: ' ' },
    { scope: 'public' },
    { pendingVerification: false },
    { summary: 'https://example.invalid/token' },
    { sourceLabel: 'C:\\Users\\hidden' },
    { sourceLabel: '/home/private/file' },
    { summary: 'file:///secret' },
    { collectedAt: '2026-02-30T12:00:00Z' },
    { sourceUrl: 'javascript:void(0)' },
    { usage: '' },
    { referenceId: '../file' },
    { sourceUrl: 'https://user:password@example.invalid' },
    { requestId: '..' },
    { rights: { publishSummary: true } },
  ])
    assert.ok(validateReferenceInput({ ...entry, ...patch }), JSON.stringify(patch))
})
