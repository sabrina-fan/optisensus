import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { resolveTools } from '../src/render/engine-support.ts'
import { listProjectAssets, type AssetView } from './support/assets-http-flow.mts'
import {
  createEditorGroup,
  editorStateOf,
  errorCodeOf,
  initEditor,
  requestEditor,
  saveEditorRevision,
  type EditorGroup,
} from './support/editor-http-flow.mts'
import { targetOf, bodyAs } from './support/library-http-client.mts'
import { deleteLibrary, uploadNewVideo } from './support/library-http-fixtures.mts'
import { startLibraryApiHarness, type LibraryApiHarness } from './support/library-http-setup.mts'
import { makeMp4 } from './support/library-media-fixtures.mts'
import { makeSyntheticMp4 } from './support/popost-fixtures.mts'

let api: LibraryApiHarness
before(async () => {
  api = await startLibraryApiHarness({ media: true })
})
after(async () => {
  await api?.stop()
})

function webm(audioOnly = false) {
  const signal = audioOnly ? 'sine=frequency=440:duration=1' : 'color=green:size=320x320:rate=25:duration=1'
  return execFileSync(
    resolveTools(undefined).ffmpegPath,
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'lavfi',
      '-i',
      signal,
      ...(audioOnly ? ['-c:a', 'libopus'] : ['-c:v', 'libvpx-vp9']),
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 10000 },
  )
}

async function add(target: EditorGroup, relativePath: string, bytes: Buffer) {
  const { group, project } = target
  const item = await uploadNewVideo(
    api.ctx,
    { target: targetOf(group, project.id), cookie: group.account.cookie },
    { relativePath, bytes },
  )
  const response = await listProjectAssets(api.ctx, group, project)
  const asset = bodyAs<{ assets: AssetView[] }>(response).assets.find(
    (row) => row.currentVersion?.fileName === relativePath,
  )
  assert.ok(asset?.currentVersion)
  return { item, ref: { assetId: asset.id, versionId: asset.currentVersion.versionId } }
}

type Ref = Awaited<ReturnType<typeof add>>['ref']
function init(target: EditorGroup, source: Ref) {
  return initEditor(api.ctx, target, {
    source,
    width: 320,
    height: 320,
    fps: 25,
    frameCount: 25,
    subtitles: [],
  })
}
function replace(target: EditorGroup, ref: Ref, expectedRevision = 0) {
  return saveEditorRevision(api.ctx, target, {
    expectedRevision,
    replacements: [{ ...ref, fromFrame: 0, toFrame: 25 }],
    subtitles: [],
  })
}
async function state({ group, project }: EditorGroup) {
  return editorStateOf(await requestEditor(api.ctx, group, project.id, ''), 200)
}

test('CY-002/001 坏 WebM 与纯音频不可初始化，失败后同工程仍可选择有效原片', async () => {
  const target = await createEditorGroup(api.ctx, 'edbad')
  for (const [path, bytes] of [
    ['bad.webm', Buffer.from('invalid')],
    ['sound.webm', webm(true)],
    ['bad.mp4', Buffer.from('invalid')],
  ] as const) {
    const bad = await add(target, path, bytes)
    const denied = await init(target, bad.ref)
    assert.equal(denied.status, 422)
    assert.equal(errorCodeOf(denied), 'EDITOR_SOURCE_UNSUPPORTED')
    assert.equal(bad.item.corrupt, true)
    assert.equal((await state(target)).initialized, false)
  }
  const valid = await add(target, 'valid.webm', webm())
  assert.equal(valid.item.corrupt, false)
  assert.equal(editorStateOf(await init(target, valid.ref), 201).currentRevision, 0)
})

test('CY-001 仅有尺寸与时长的 MP4 容器不能创建工程', async () => {
  const target = await createEditorGroup(api.ctx, 'edheader')
  const header = await add(target, 'header.mp4', makeMp4({ width: 320, height: 320, durationMs: 1000 }))
  const result = await init(target, header.ref)
  assert.equal(result.status, 422)
  assert.equal(errorCodeOf(result), 'EDITOR_SOURCE_UNSUPPORTED')
  assert.equal((await state(target)).initialized, false)
})

test('CY-001 损坏替换与读取失败不写修订，并发有效替换只写一次，撤权保留历史', async () => {
  const target = await createEditorGroup(api.ctx, 'edreplace')
  const source = await add(target, 'source.mp4', makeSyntheticMp4({ width: 320, height: 320 }))
  const initial = editorStateOf(await init(target, source.ref), 201)
  const bad = await add(target, 'bad.webm', Buffer.from('invalid'))
  const rejected = await replace(target, bad.ref)
  assert.equal(rejected.status, 422)
  assert.equal(errorCodeOf(rejected), 'EDITOR_REPLACEMENT_ASSET_INVALID')
  const clip = await add(target, 'take.webm', webm())
  for (const mode of ['empty', 'content-type'] as const) {
    api.platform.corruptNextRead(mode)
    const failed = await replace(target, clip.ref)
    assert.equal(failed.status, 404)
    assert.equal(errorCodeOf(failed), 'EDITOR_ASSET_VERSION_UNAVAILABLE')
    assert.deepEqual(await state(target), initial)
  }
  const race = await Promise.all([replace(target, clip.ref), replace(target, clip.ref)])
  assert.deepEqual(
    race.map((r) => r.status).sort((a, b) => a - b),
    [201, 409],
  )
  const saved = await state(target)
  assert.equal(saved.revisions.length, 2)
  assert.equal(saved.active?.summary.replacements[0]?.versionId, clip.ref.versionId)
  assert.ok(api.platform.markPendingDelete(clip.ref.versionId))
  const revoked = await replace(target, clip.ref, 1)
  assert.equal(revoked.status, 404)
  assert.deepEqual(await state(target), saved)
})

test('CY-001 读取期间删除库素材，已签发的读取不能创建工程', async () => {
  const target = await createEditorGroup(api.ctx, 'eddelete')
  const source = await add(target, 'removed.webm', webm())
  const read = api.platform.pauseNextRead()
  const request = init(target, source.ref)
  try {
    await read.firstChunk
    const actor = { target: targetOf(target.group, target.project.id), cookie: target.group.account.cookie }
    assert.equal((await deleteLibrary(api.ctx, actor, source.item.id)).status, 200)
  } finally {
    read.release()
  }
  const result = await request
  assert.equal(result.status, 404)
  assert.equal(errorCodeOf(result), 'EDITOR_ASSET_UNAVAILABLE')
  assert.equal((await state(target)).initialized, false)
})

test('CY-001 请求中止会停止原片读取，重试可正常初始化', async () => {
  const target = await createEditorGroup(api.ctx, 'edabort')
  const source = await add(target, 'cancel.webm', webm())
  const { group, project } = target
  const url =
    api.base +
    '/v1/workbench/workspaces/' +
    group.workspaceId +
    '/workbenches/cy/projects/' +
    project.id +
    '/editor/init'
  const read = api.platform.pauseNextRead()
  const controller = new AbortController()
  const pending = fetch(url, {
    method: 'POST',
    signal: controller.signal,
    headers: { cookie: group.account.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      source: source.ref,
      width: 320,
      height: 320,
      fps: 25,
      frameCount: 25,
      subtitles: [],
    }),
  })
  try {
    await read.firstChunk
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    await Promise.race([
      read.aborted,
      new Promise((_, reject) => setTimeout(() => reject(new Error('读取未停止')), 2500).unref()),
    ])
  } finally {
    read.release()
  }
  assert.equal((await state(target)).initialized, false)
  assert.equal(editorStateOf(await init(target, source.ref), 201).currentRevision, 0)
})
