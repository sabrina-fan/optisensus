import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBoundedResponseText } from '../src/platform-upload.ts'
import { resolveApiUploadLimits } from '../src/upload-limits.ts'
import { uploadView } from './support/assets-platform-stub-state.mts'
import { REFERENCE_PART_SIZE_BYTES } from './support/jm-008-reference-http-media.mts'

test('JM-008 人物视频多分片上传状态回执可在默认 JSON 限制内完整读取', async () => {
  // 只模拟 12 秒、96 kbit/s 音轨的数据量，无需编码或启动数据库。
  const bytes = Buffer.alloc((12 * 96_000) / 8)
  const partSizeBytes = REFERENCE_PART_SIZE_BYTES
  const parts = new Map<number, Buffer>()
  for (let offset = 0; offset < bytes.length; offset += partSizeBytes) {
    parts.set(parts.size + 1, bytes.subarray(offset, offset + partSizeBytes))
  }
  assert.ok(parts.size > 1)
  const upload = uploadView({
    uploadId: 'jm-008-person',
    scope: { ownerNamespace: 'jm-008', clientId: 'jm', environment: 'test', tenantId: 'test' },
    status: 'pending',
    fileName: '人物参考.mp4',
    contentType: 'video/mp4',
    byteSize: bytes.length,
    retentionClass: 'original',
    partSizeBytes,
    partCount: parts.size,
    parts,
    expiresAt: Date.now() + 60_000,
  })
  const response = Response.json({ upload })
  const text = await readBoundedResponseText(response, resolveApiUploadLimits({}).json)
  assert.ok(text !== undefined, `${parts.size} 片的上传状态回执读取失败`)
  assert.deepEqual(JSON.parse(text), { upload })
})
