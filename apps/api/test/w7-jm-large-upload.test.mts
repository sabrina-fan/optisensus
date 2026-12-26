import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { parseFirstSegmentUploadBody } from '../src/jm/prompt-policy.ts'
import { parseSegmentUploadBody } from '../src/jm/segment-policy.ts'
import { parseBenchmarkUploadBody } from '../src/jm/transcription-policy.ts'
import { JM_MAX_BYTES } from '../src/jm/values.ts'
import { parseCreateUploadBody } from '../src/jm/policy.ts'
import { registerApiBodyParsers } from '../src/request-body-parser.ts'
import { resolveApiUploadLimits } from '../src/upload-limits.ts'

const uploadPath = '/v1/workbench/workspaces/ws-1/workbenches/jm/library/lib-1/uploads'

test('W7 JM 2GiB 上限在各上传策略中保留且仅拒绝超出 1 字节的文件', () => {
  const parsers: [string, (byteSize: number) => { ok: boolean; value?: { byteSize: number } }][] = [
    [
      '素材库',
      (byteSize) =>
        parseCreateUploadBody({ role: 'person', fileName: 'clip.mp4', contentType: 'video/mp4', byteSize }),
    ],
    [
      '对标视频',
      (byteSize) => parseBenchmarkUploadBody({ fileName: 'clip.mp4', contentType: 'video/mp4', byteSize }),
    ],
    [
      '片段视频',
      (byteSize) => parseSegmentUploadBody({ fileName: 'clip.mp4', contentType: 'video/mp4', byteSize }),
    ],
    [
      '首段视频',
      (byteSize) => parseFirstSegmentUploadBody({ fileName: 'clip.mp4', contentType: 'video/mp4', byteSize }),
    ],
  ]
  for (const [label, parse] of parsers) {
    const accepted = parse(JM_MAX_BYTES)
    assert.equal(accepted.ok, true, label)
    assert.equal(accepted.value?.byteSize, 2 * 1024 * 1024 * 1024, label)
    const rejected = parse(JM_MAX_BYTES + 1)
    assert.equal(rejected.ok, false, label)
  }
})

test('W7 JM 大文件创建上传元数据经默认 API 解析器与策略完整保留', async () => {
  const limits = resolveApiUploadLimits({})
  assert.equal(limits.json, 1024 * 1024)
  assert.equal(limits.binaryBytes, 300_000_000)
  const fastify = Fastify({ logger: false })
  registerApiBodyParsers(fastify, limits)
  fastify.post(uploadPath, async (request, reply) => {
    const parsed = parseCreateUploadBody(request.body)
    if (!parsed.ok) {
      return reply.code(parsed.code === 'JM_UPLOAD_TOO_LARGE' ? 413 : 400).send({
        code: parsed.code ?? 'INVALID_JM_INPUT',
      })
    }
    return reply.code(201).send({ byteSize: parsed.value.byteSize, fileName: parsed.value.fileName })
  })
  await fastify.listen({ host: '127.0.0.1', port: 0 })
  const address = fastify.server.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}${uploadPath}`
  try {
    const maxBody = JSON.stringify({
      role: 'person',
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      byteSize: 2 * 1024 * 1024 * 1024,
    })
    assert.equal(maxBody.length < 1024, true)
    const accepted = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: maxBody,
    })
    assert.equal(accepted.status, 201)
    assert.deepEqual(await accepted.json(), { byteSize: 2 * 1024 * 1024 * 1024, fileName: '人物参考.mp4' })

    const tooLarge = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'person',
        fileName: 'clip.mp4',
        contentType: 'video/mp4',
        byteSize: 2 * 1024 * 1024 * 1024 + 1,
      }),
    })
    assert.equal(tooLarge.status, 413)
    assert.deepEqual(await tooLarge.json(), { code: 'JM_UPLOAD_TOO_LARGE' })

    const oversizedJson = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'person', padding: 'x'.repeat(1024 * 1024) }),
    })
    assert.equal(oversizedJson.status, 413)
    await oversizedJson.arrayBuffer()
  } finally {
    fastify.server.closeAllConnections()
    await fastify.close()
  }
})
