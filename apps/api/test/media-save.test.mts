import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { parseCreateArchiveBody } from '../src/delivery/index.ts'

test('SH-MEDIA-SAVE 三台只接受提交的文件内容，不能夹带临时地址、越权版本或公开指令', () => {
  const bytes = Buffer.from('synthetic-media')
  const now = new Date('2026-12-30T00:00:00Z')
  for (const [workbench, kind] of [
    ['ic', 'media'],
    ['cy', 'video'],
    ['jm', 'final'],
  ] as const) {
    const item = {
      itemKey: 'item-1',
      kind,
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      contentBase64: bytes.toString('base64'),
    }
    const input = { archiveKey: 'media-save', items: [item] }
    assert.equal(parseCreateArchiveBody(input, workbench, now).ok, true)
    for (const extra of [
      { url: 'https://example.invalid/temporary' },
      { versionId: 'foreign' },
      { platformVersionId: 'foreign' },
      { publish: true },
    ]) {
      assert.equal(
        parseCreateArchiveBody({ ...input, items: [{ ...item, ...extra }] }, workbench, now).ok,
        false,
      )
      assert.equal(parseCreateArchiveBody({ ...input, ...extra }, workbench, now).ok, false)
    }
  }
})
