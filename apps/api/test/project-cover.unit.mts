import { createCanvas } from '@napi-rs/canvas'
import { expect, it, vi } from 'vitest'
import { sha256Hex } from '../src/delivery/manifest.ts'
import { readCover } from '../src/delivery/project-cover.ts'
import { parseImageInfo } from '../src/frame-image-info.ts'

const bytes = createCanvas(640, 360).toBuffer('image/png')
const source = {
  versionId: 'version1',
  contentType: 'image/png',
  byteSize: bytes.length,
  sha256: sha256Hex(bytes),
}
const grant = {
  versionId: source.versionId,
  purpose: 'preview',
  method: 'GET',
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  grantId: 'g',
  url: 'https://storage.example.test/v1/cos/grants/g?sig=synthetic',
}
function read(
  change: Partial<typeof grant> = {},
  body = bytes,
  version: Partial<typeof source & { retentionUntil: string; retentionClass: string; status: string }> = {},
  input = source,
  baseUrl = 'https://storage.example.test',
) {
  const fetchImage = vi.fn(
    async () => new Response(new Uint8Array(body), { headers: { 'content-type': 'image/png' } }),
  )
  const platform = {
    async issueReadGrant() {
      return { ...grant, ...change }
    },
    async getVersion() {
      return {
        ...source,
        status: 'ready',
        retentionClass: 'result',
        fileName: 'secret.png',
        createdAt: '',
        graceUntil: '',
        retentionUntil: grant.expiresAt,
        ...version,
      }
    },
  }
  const result = readCover(input, {
    platform,
    baseUrl,
    caller: { ownerNamespace: 'ns', actorId: 'a' },
    fetchImage,
  })
  return { fetchImage, result }
}
it('预览只读取已配置的中台路径，回环域名也要验证端口', async () => {
  const host = 'http://127.0.0.1:4101'
  const prefix = host + '/platform-api'
  const cover = (origin: string) =>
    read({ url: origin + '/v1/cos/grants/g?sig=synthetic' }, bytes, {}, source, prefix)
  for (const origin of ['http://127.0.0.1:4102', host, host + '/wrong']) {
    const { fetchImage, result } = cover(origin)
    expect((await result).state).toBe('unavailable')
    expect(fetchImage).not.toHaveBeenCalled()
  }
  expect((await cover(prefix).result).state).toBe('ready')
})

it('已授权原图只返回缩小后的作品封面和期限', async () => {
  const result = await read().result
  expect(result.state).toBe('ready')
  if (result.state !== 'ready') throw Error()
  expect(parseImageInfo(Buffer.from(result.jpeg, 'base64'))).toMatchObject({
    ok: true,
    info: { format: 'jpeg', width: 240, height: 135 },
  })
  expect(Object.keys(result).sort()).toEqual(['expiresAt', 'jpeg', 'state'])
})
it.each([
  { purpose: 'transfer' },
  { method: 'PUT' },
  { url: 'https://storage.example.test/v1/cos/grants/other' },
  { url: 'https://storage.example.test@elsewhere.example.test/v1/cos/grants/g' },
  { url: 'https://elsewhere.example.test/image' },
  { versionId: 'other' },
  { expiresAt: 'invalid' },
  { expiresAt: '2001-01-01T00:00:00Z' },
])('拒绝无效的预览授权 %j', async (change) => {
  const { fetchImage, result } = read(change)
  expect((await result).state).not.toBe('ready')
  expect(fetchImage).not.toHaveBeenCalled()
})
it('拒绝版本摘要错配、类型不符和损坏的内容', async () => {
  for (const change of [{ sha256: 'wrong' }, { contentType: 'video/mp4' }, { byteSize: bytes.length + 1 }]) {
    const { fetchImage, result } = read({}, bytes, change)
    expect((await result).state).not.toBe('ready')
    expect(fetchImage).not.toHaveBeenCalled()
  }
  expect((await read({}, Buffer.alloc(bytes.length)).result).state).not.toBe('ready')
})

it('已过期、未完成或非结果版本不读取，预览期限不会超过留存期限', async () => {
  const expired = read({}, bytes, { retentionUntil: '2001-01-01T00:00:00Z' })
  expect(await expired.result).toEqual({ state: 'expired' })
  expect(expired.fetchImage).not.toHaveBeenCalled()
  for (const change of [{ retentionClass: 'original' }, { status: 'pending' }]) {
    const denied = read({}, bytes, change)
    expect(await denied.result).toEqual({ state: 'unavailable' })
    expect(denied.fetchImage).not.toHaveBeenCalled()
  }
  const retentionUntil = new Date(Date.now() + 30000).toISOString()
  expect(await read({}, bytes, { retentionUntil }).result).toMatchObject({
    state: 'ready',
    expiresAt: retentionUntil,
  })
})

it('超过 2 MiB 的结果不拉取，流式返回超出声明长度时拒绝', async () => {
  const oversized = { ...source, byteSize: 2 * 1024 * 1024 + 1 }
  const denied = read({}, bytes, oversized, oversized)
  expect(await denied.result).toEqual({ state: 'unavailable' })
  expect(denied.fetchImage).not.toHaveBeenCalled()
  expect(await read({}, Buffer.concat([bytes, Buffer.from([1])])).result).toEqual({ state: 'unavailable' })
})
