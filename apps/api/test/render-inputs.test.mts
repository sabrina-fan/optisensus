import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  assertInputUnchanged,
  materializeFragment,
  materializeInput,
  verifyRecipeInput,
} from '../src/render/input.ts'
import { assertRecipeRelativePath, RENDER_LIMITS } from '../src/render/recipe.ts'
import {
  copyRenderInputs,
  expectRenderError,
  expectRenderRejection,
  inputSpec,
  sha256,
  tempDir,
} from './support/render-fixtures.mts'

type CleanupContext = { after(fn: () => Promise<void> | void): void }

async function prepareInputTree(t: CleanupContext): Promise<{
  inputs: string
  outside: string
  image: { path: string; sha256: string; bytes: number; kind: 'image' }
}> {
  const inputs = await copyRenderInputs(t)
  const outside = await tempDir(t, 'render-outside-')
  writeFileSync(join(outside, 'secret.png'), 'not-an-image')
  symlinkSync(join(outside, 'secret.png'), join(inputs, 'link.png'))
  mkdirSync(join(outside, 'dir'), { recursive: true })
  writeFileSync(join(outside, 'dir', 'pic.png'), readFileSync(join(inputs, 'project', 'rounded.png')))
  symlinkSync(join(outside, 'dir'), join(inputs, 'sub'))
  mkdirSync(join(inputs, 'folder'))
  const image = inputSpec(inputs, 'project/rounded.png', 'image')
  return { inputs, outside, image: { ...image, kind: 'image' } }
}

test('输入校验允许合法输入并拒绝越界与符号链接', async (t) => {
  const { inputs, outside, image } = await prepareInputTree(t)
  const verified = await verifyRecipeInput(inputs, image)
  assert.equal(verified.relativePath, image.path)
  assert.equal(verified.mime, 'image/png')
  assert.equal(verified.bytes, image.bytes)
  assert.equal(verified.snapshot.sha256, image.sha256)
  const video = inputSpec(inputs, 'cuts.mp4', 'video')
  assert.equal((await verifyRecipeInput(inputs, video)).mime, 'video/mp4')
  expectRenderError(
    () => assertRecipeRelativePath('../secret.png'),
    'RENDER_PATH_FORBIDDEN',
    'PATH:input.path',
  )
  const rejects: [string, string, string][] = [
    ['../outside.png', 'RENDER_PATH_FORBIDDEN', 'PATH:input.path'],
    ['link.png', 'RENDER_PATH_FORBIDDEN', 'PATH:link.png.symlink'],
    ['sub/pic.png', 'RENDER_PATH_FORBIDDEN', 'PATH:sub/pic.png.escape'],
    ['folder', 'RENDER_PATH_FORBIDDEN', 'PATH:folder.type'],
  ]
  for (const [path, code, detail] of rejects) {
    await expectRenderRejection(verifyRecipeInput(inputs, { ...image, path }), code, detail)
  }
  await expectRenderRejection(
    verifyRecipeInput(join(outside, 'missing-root'), image),
    'RENDER_PATH_FORBIDDEN',
    'PATH:inputs-root',
  )
})

test('输入校验拒绝缺失、摘要大小类型不符与超大文件', async (t) => {
  const { inputs, image } = await prepareInputTree(t)
  await expectRenderRejection(
    verifyRecipeInput(inputs, { ...image, path: 'missing.png' }),
    'RENDER_INPUT_MISMATCH',
    'MISSING:missing.png',
  )
  await expectRenderRejection(
    verifyRecipeInput(inputs, { ...image, bytes: image.bytes - 1 }),
    'RENDER_INPUT_MISMATCH',
    'INPUT:bytes',
  )
  await expectRenderRejection(
    verifyRecipeInput(inputs, { ...image, sha256: '0'.repeat(64) }),
    'RENDER_INPUT_MISMATCH',
    'INPUT:sha256',
  )
  await expectRenderRejection(
    verifyRecipeInput(inputs, { ...image, kind: 'video' }),
    'RENDER_INPUT_MISMATCH',
    'INPUT:magic',
  )
  const large = await tempDir(t, 'render-large-')
  writeFileSync(join(large, 'big.png'), readFileSync(join(inputs, 'project', 'rounded.png')))
  const specLarge = { path: 'big.png', sha256: image.sha256, bytes: image.bytes, kind: 'image' as const }
  await assert.doesNotReject(verifyRecipeInput(large, specLarge))
  writeFileSync(join(large, 'giant.png'), Buffer.alloc(RENDER_LIMITS.maxImageBytes + 1))
  await expectRenderRejection(
    verifyRecipeInput(large, { ...specLarge, path: 'giant.png' }),
    'RENDER_INPUT_TOO_LARGE',
    `MAX_BYTES:${RENDER_LIMITS.maxImageBytes}`,
  )
})

function statMode(path: string): number {
  return lstatSync(path).mode & 0o777
}

test('输入与片段物化为只读副本，原片变化可被检测', async (t) => {
  const inputs = await copyRenderInputs(t)
  const scratchDir = await tempDir(t, 'render-materialize-')
  const image = inputSpec(inputs, 'project/rounded.png', 'image')
  const verified = await verifyRecipeInput(inputs, image)
  const materialized = await materializeInput(verified, scratchDir)
  assert.equal(materialized.path, join(scratchDir, 'source.png'))
  assert.equal(statMode(materialized.path) & 0o222, 0)
  assert.ok(materialized.dataUrl.startsWith('data:image/png;base64,'))
  const encoded = materialized.dataUrl.split(',')[1] ?? ''
  assert.equal(sha256(Buffer.from(encoded, 'base64')), image.sha256)
  const fragment = await materializeFragment('export const x = 1', scratchDir)
  assert.equal(fragment.path, join(scratchDir, 'fragment.tsx'))
  assert.equal(fragment.sha256, sha256('export const x = 1'))
  assert.equal(statMode(fragment.path) & 0o222, 0)
  assert.equal(readFileSync(fragment.path, 'utf8'), 'export const x = 1')

  await assert.doesNotReject(assertInputUnchanged(inputs, image, verified.snapshot))
  const target = join(inputs, 'project', 'rounded.png')
  utimesSync(target, new Date(), new Date(Date.now() + 2000))
  await expectRenderRejection(
    assertInputUnchanged(inputs, image, verified.snapshot),
    'RENDER_INPUT_CHANGED',
    'INPUT:mutated',
  )
  const before = verified.snapshot
  writeFileSync(target, Buffer.concat([verified.bytesData, Buffer.from('x')]))
  await expectRenderRejection(
    assertInputUnchanged(inputs, image, before),
    'RENDER_INPUT_CHANGED',
    /输入文件大小与固定配方不一致/u,
  )
})
