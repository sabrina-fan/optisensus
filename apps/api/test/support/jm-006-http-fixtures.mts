import { deflateSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp003Simulator, ProbeFixture } from './mp-003-simulator.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { jmSend, jmTaskPath } from './jm-http-flow.mts'
import { seedBaseProfiles, setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'

export type PromptTestBase = NarrationBase & {
  mediaSimulator: Mp003Simulator
}

export const PROMPT_SCRIPT =
  '欢迎来到今天的连续口播合成测试，我们先说明本次拍摄的核心主题与结构。' +
  '第一段需要交代人物身份、目标服装以及安静明亮的米色客厅场景细节。' +
  '第二段请严格延续第一段尾帧中的固定机位、光线方向和人物站位姿势。' +
  '中间讲述时保持语速自然稳定，吐字清晰连贯，不要添加字幕贴纸或背景音乐。' +
  '最后一句自然收声并保持眼神交流，让整段连续口播的接缝显得干净流畅。'

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

/** Synthesize a valid solid-color PNG with exact IHDR dimensions (zero external dependencies). */
export function syntheticPng(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = rgb[0]
    row[2 + x * 3] = rgb[1]
    row[3 + x * 3] = rgb[2]
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 1 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Minimal valid ISO-BMFF (MP4 ftyp) header payload with distinct synthetic tag for SHA-256 uniqueness. */
export function syntheticMp4(tag: string): Buffer {
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, 0x69,
    0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ])
  const freePayload = Buffer.from(`synthetic-jm-006:${tag}`, 'utf8')
  const freeHeader = Buffer.alloc(8)
  freeHeader.writeUInt32BE(freeHeader.length + freePayload.length, 0)
  freeHeader.write('free', 4, 'ascii')
  return Buffer.concat([ftyp, freeHeader, freePayload])
}

export async function promptTestBase(
  ctx: PermissionContext,
  simulator: Mp005Simulator,
  mediaSimulator: Mp003Simulator,
  slug: string,
): Promise<PromptTestBase> {
  const group = await createSyntheticGroup(ctx, `jm-006-${slug}`, 'jm')
  seedBaseProfiles(simulator, group.namespace)
  await setBudget(ctx, group, 'synthetic-video-v1', 'provider_fee_micros', 5_000_000)
  const project = await createNamedProject(ctx, group, `JM-006 ${slug} 合成项目`)
  return { ctx, group, project, simulator, mediaSimulator }
}

function actionPath(base: PromptTestBase, taskId: string, suffix: string): string {
  return `${jmTaskPath(base.group, base.project.id)}/${taskId}${suffix}`
}

export function getPrompts(base: PromptTestBase, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', actionPath(base, taskId, '/prompts'))
}

export function savePrompts(base: PromptTestBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'PUT', actionPath(base, taskId, '/prompts'), body)
}

function createFirstUpload(base: PromptTestBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/first-segment/uploads'), body)
}

export function completeFirstUpload(
  base: PromptTestBase,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/first-segment/complete'), body)
}

export function extractTailFrame(base: PromptTestBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/tail-frame'), body)
}

export function tailReadGrant(
  base: PromptTestBase,
  taskId: string,
  body: unknown = { purpose: 'preview' },
): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/tail-frame/read-grant'), body)
}

export async function uploadFirstSegmentBytes(
  base: PromptTestBase,
  taskId: string,
  input: {
    expectedVersion: number
    fileName: string
    bytes: Buffer
    probeWidth: number
    probeHeight: number
    probe?: ProbeFixture
  },
): Promise<ApiResponse> {
  const created = await createFirstUpload(base, taskId, {
    fileName: input.fileName,
    contentType: 'video/mp4',
    byteSize: input.bytes.length,
  })
  assert.equal(created.status, 201, `创建首段上传失败: ${created.text}`)
  const upload = (
    created.body as {
      upload: { uploadId: string; partSizeBytes: number; uploadGrant: { url: string; method: string } }
    }
  ).upload
  base.mediaSimulator.setProbeOverride({
    width: input.probeWidth,
    height: input.probeHeight,
    durationPts: 5000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    ...input.probe,
  })
  const parts = splitParts(input.bytes, upload.partSizeBytes)
  for (let i = 0; i < parts.length; i += 1) {
    await putPart(upload.uploadGrant.url, i + 1, parts[i]!, 'video/mp4')
  }
  return completeFirstUpload(base, taskId, {
    expectedVersion: input.expectedVersion,
    uploadId: upload.uploadId,
    sha256: sha256Hex(input.bytes),
  })
}

export function assertNoPromptLeak(response: ApiResponse): void {
  for (const forbidden of ['readGrant', 'writeGrant', 'objectVersion', 'expiresAt', 'ownerNamespace']) {
    assert.ok(!response.text.includes(forbidden), `JM-006 响应不得泄露 ${forbidden}`)
  }
}
