import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { partBoundsOf, sha256HexOf, sha256OfBlob, totalPartCount } from '../lib/upload-stream.ts'

test('W7 前端增量 SHA-256 与分块摘要保持一致', async () => {
  const len = 200_001
  const bytes = new Uint8Array(len)
  for (let index = 0; index < len; index += 1) bytes[index] = (index * 31 + 7) & 0xff
  const expected = createHash('sha256').update(bytes).digest('hex')
  assert.equal(sha256HexOf(bytes), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 997), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 199_999), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 4097), expected)
  assert.equal(await sha256OfBlob(new Blob([])), createHash('sha256').digest('hex'))
  await assert.rejects(() => sha256OfBlob(new Blob([bytes]), 0), /SHA-256 分块大小非法/u)
})

test('W7 前端分片边界计算覆盖大文件与非法分片号', () => {
  assert.equal(totalPartCount(17 * 1024 * 1024, 5 * 1024 * 1024), 4)
  assert.deepEqual(partBoundsOf(17 * 1024 * 1024, 5 * 1024 * 1024, 4), {
    start: 15 * 1024 * 1024,
    end: 17 * 1024 * 1024,
  })
  assert.equal(totalPartCount(2 * 1024 * 1024 * 1024, 5 * 1024 * 1024), 410)
  assert.deepEqual(partBoundsOf(2 * 1024 * 1024 * 1024, 5 * 1024 * 1024, 410), {
    start: 409 * 5 * 1024 * 1024,
    end: 2 * 1024 * 1024 * 1024,
  })
  assert.equal(partBoundsOf(10, 4, 0), undefined)
  assert.equal(partBoundsOf(10, 4, 4), undefined)
})
