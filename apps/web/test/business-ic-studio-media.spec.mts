import { expect } from '@playwright/test'
import { hypitStudio, remakeUpload } from '../lib/business-api/ic.ts'
import { test, denied, now, icPath, projectPath } from './business-ic-studio-http.mts'

const uploads = projectPath + '/assets/uploads'
const target = 'https://media.invalid/part?sig=test'
const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const source = { assetId: 'asset1', versionId: 'version2' }
const completed = { status: 'ok', asset: { id: 'asset1' }, version: { versionId: 'version2' } }
function ticket() {
  return Response.json({
    status: 'ok',
    upload: {
      uploadId: 'u/1',
      partSizeBytes: 2,
      partCount: 2,
      uploadGrant: { method: 'PUT', url: target, expiresAt: '2099-01-01T00:00:00Z' },
    },
  })
}
function uploadCalls(category: string, fileName: string, contentType: string) {
  return [
    ['POST', uploads, { fileName, contentType, byteSize: 3 }],
    ['PUT', target + '&partNumber=1', 'ab'],
    ['PUT', target + '&partNumber=2', 'c'],
    ['POST', uploads + '/u%2F1/complete', { sha256, name: fileName, category, purpose: 'reference' }],
  ]
}

for (const [kind, name, mime] of [
  ['audio', 'voice.wav', 'audio/wav'],
  ['video', 'clip.mp4', 'video/mp4'],
] as const) {
  test('上传配音参考音视频并登记配音参考版本 ' + kind, async ({ api }) => {
    api.respond(ticket(), new Response(null), new Response(null), Response.json(completed, { status: 201 }))
    const file = new File(['abc'], name, { type: mime })
    const result = await remakeUpload.uploadAssetMedia('w 1', 'p 2', file, kind)
    expect(result).toEqual({
      ok: true,
      status: 201,
      value: { ...source, kind, fileName: name, contentType: mime, sha256 },
    })
    expect(api.requests).toEqual(uploadCalls(kind, name, mime))
    for (const { request } of api.calls.slice(1, 3)) {
      expect(request.headers.get('content-type')).toBe(mime)
      expect(request.credentials).toBe('omit')
    }
  })
}
for (const [step, count] of [
  ['申请', 1],
  ['分片', 2],
  ['登记', 4],
] as const) {
  test('配音参考' + step + '被拒时停止，不重传或重复登记', async ({ api }) => {
    api.respond(
      ...[ticket(), new Response(null), new Response(null)].slice(0, count - 1),
      Response.json(denied, { status: 403 }),
    )
    const file = new File(['abc'], 'voice.wav', { type: 'audio/wav' })
    const result = await remakeUpload.uploadAssetMedia('w 1', 'p 2', file, 'audio')
    expect(result).toMatchObject({
      ok: false,
      error: { status: 403, code: count === 2 ? 'UPLOAD_FORBIDDEN' : 'ACCESS_DENIED' },
    })
    expect(api.requests).toEqual(uploadCalls('audio', 'voice.wav', 'audio/wav').slice(0, count))
  })
}

const entryId = 'entry/1'
const grantUrl = 'https://media.invalid/original?sig=local'
const grant = {
  grantId: 'g1',
  entryId,
  versionId: 'personal1',
  url: grantUrl,
  method: 'GET',
  purpose: 'transfer',
  expiresAt: '2099-01-01T00:00:00Z',
}
const readCalls = [
  ['POST', icPath + '/personal-assets/entries/entry%2F1/read-grants', { purpose: 'transfer' }],
  ['GET', grantUrl, ''],
]
function copy(byteSize = 3) {
  const project = { workspaceId: 'w 1', projectId: 'p 2', storageKey: 'local', canWrite: true }
  const file = {
    assetVersionId: 'personal1',
    fileName: 'clip.mp4',
    contentType: 'video/mp4',
    byteSize,
    sha256,
    width: null,
    height: null,
    durationMs: null,
  }
  const entry = {
    id: entryId,
    kind: 'video' as const,
    title: '原片',
    content: null,
    assetVersionId: 'personal1',
    file,
    tags: [],
    category: null,
    source: null,
    metadata: null,
    createdAt: now,
    updatedAt: now,
    references: [],
  }
  return hypitStudio.resolveReplacement(
    project,
    { kind: 'personal', entryId },
    {
      personalVideos: [entry],
      assets: [],
      profiles: [],
      visionProfiles: [],
      speech: [],
      policies: [],
      canvases: [],
    },
  )
}
test('申请复制个人视频，下载授权个人原片并校验大小，登记项目版本后刷新', async ({ api }) => {
  api.respond(
    Response.json({ status: 'ok', grant }),
    new Response('abc'),
    ticket(),
    new Response(null),
    new Response(null),
    Response.json(completed),
  )
  expect(await copy()).toEqual({ source, refresh: true })
  expect(api.requests).toEqual([...readCalls, ...uploadCalls('video', 'clip.mp4', 'video/mp4')])
  expect(api.calls[1]?.request.cache).toBe('no-store')
})
for (const stage of ['授权', '下载']) {
  test('个人视频' + stage + '被拒后不上传', async ({ api }) => {
    if (stage === '下载') api.respond(Response.json({ status: 'ok', grant }))
    api.respond(Response.json(denied, { status: 403 }))
    await expect(copy()).rejects.toThrow()
    expect(api.requests).toEqual(readCalls.slice(0, stage === '授权' ? 1 : 2))
  })
}
test('个人视频声明超限时不申请授权，实际下载超限时不写项目', async ({ api }) => {
  const oversized = 100 * 1024 * 1024 + 1
  await expect(copy(oversized)).rejects.toThrow(/100 MB/u)
  expect(api.calls).toHaveLength(0)
  const chunk = new Blob([new Uint8Array(1024 * 1024)])
  const download = new Response(null)
  download.blob = async () => new Blob([...Array<Blob>(100).fill(chunk), 'x'])
  api.respond(Response.json({ status: 'ok', grant }), download)
  await expect(copy()).rejects.toThrow(/100 MB/u)
  expect(api.requests).toEqual(readCalls)
})
