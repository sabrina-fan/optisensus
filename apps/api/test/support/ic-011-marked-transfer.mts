import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { ffmpegPathForTests } from './hypit-fixtures.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  createIcWorkspace,
  exportZip,
  fetchReadGrant,
  importZip,
  listPersonal,
  sha256Hex,
  sharedVideoPackage,
  signInAgain,
} from './personal-assets-http-setup.mts'

function markedClip() {
  return execFileSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=black:s=320x180:d=2:r=12,drawbox=x=264:y=12:w=40:h=20:c=white:t=fill',
      '-c:v',
      'libvpx',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
}

function verifyFrames(input: Buffer) {
  const pixels = execFileSync(
    ffmpegPathForTests(),
    ['-v', 'error', '-i', 'pipe:0', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'],
    { input, timeout: 15000, maxBuffer: 2000000 },
  )
  const stride = 320 * 180
  assert.equal(pixels.length, stride * 24)
  for (let i = 0; i < 24; i++) {
    const row = i * stride + 22 * 320
    assert.ok(pixels[row + 284]! > 230 && pixels[row + 248]! < 25)
  }
}

export async function verifyMarkedTransfer(ctx: FlowContext) {
  const source = await createIcWorkspace(ctx, 'marked-source')
  const dest = await createIcWorkspace(ctx, 'marked-copy')
  const original = markedClip()
  const upload = await importZip(
    ctx,
    source.account.cookie,
    source.workspaceId,
    sharedVideoPackage(original).archive,
  )
  assert.equal(upload.status, 201)
  const list = await listPersonal(ctx, source.account.cookie, source.workspaceId)
  const video = list.entries.find((e) => e.kind === 'video')!
  const bundle = await exportZip(ctx, source.account.cookie, source.workspaceId, { entryIds: [video.id] })
  assert.equal(bundle.status, 200)
  const archive = (bundle.body as { package: { contentBase64: string } }).package
  const imported = await importZip(
    ctx,
    dest.account.cookie,
    dest.workspaceId,
    Buffer.from(archive.contentBase64, 'base64'),
  )
  assert.equal(imported.status, 201, imported.text)
  const cookie = await signInAgain(ctx, dest.account.email)
  const copy = await listPersonal(ctx, cookie, dest.workspaceId)
  assert.equal(copy.entries.length, 1)
  const entry = copy.entries[0]!
  assert.notEqual(entry.id, video.id)
  assert.notEqual(entry.assetVersionId, video.assetVersionId)
  assert.equal((await fetchReadGrant(ctx, cookie, dest.workspaceId, video.id)).status, 404)
  const result = await fetchReadGrant(ctx, cookie, dest.workspaceId, entry.id)
  assert.equal(result.status, 200)
  assert.equal(sha256Hex(result.bytes), sha256Hex(original))
  verifyFrames(result.bytes)
}
