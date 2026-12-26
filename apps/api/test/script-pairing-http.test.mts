import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { uploadNewAsset, syntheticPng } from './support/assets-http-flow.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import {
  addScript,
  addVideo,
  assertPairingError,
  boardNow,
  boardOf,
  pairingPath,
  pairingRequest,
  scriptOf,
  startScriptPairingHarness,
  transcribeBody,
  unmatchedNames,
  uploadSyntheticVideo,
  videoOf,
  type ScriptPairingHarness,
  type UploadedVideo,
  type ScriptPairingTarget,
} from './support/script-pairing-harness.mts'

let harness: ScriptPairingHarness

before(async () => {
  harness = await startScriptPairingHarness()
})

after(async () => {
  await harness?.close()
})

async function createPairingBoard(label: string): Promise<{
  target: ScriptPairingTarget
  gardenId: string
  smallId: string
  gardenTxtId: string
  gardenMdId: string
}> {
  const target = await harness.newTarget(label)
  const garden = await addVideo(harness, target, 'garden.mp4', 1)
  assert.equal(garden.response.status, 201)
  const small = await addVideo(harness, target, 'small.mkv', 2)
  assert.equal(small.response.status, 201)
  const board = await boardNow(harness, target)
  assert.equal(board.videos.length, 2)
  assert.equal(videoOf(board, 'garden.mp4').pairing.status, 'missing')
  assert.equal((await addScript(harness, target, 'garden.txt', 'TXT 文案')).status, 201)
  assert.equal((await addScript(harness, target, 'garden.md', '# MD 文案')).status, 201)
  assert.equal((await addScript(harness, target, 'other.md', '无关文案')).status, 201)
  const afterFirst = await boardNow(harness, target)
  return {
    target,
    gardenId: videoOf(afterFirst, 'garden.mp4').videoId,
    smallId: videoOf(afterFirst, 'small.mkv').videoId,
    gardenTxtId: scriptOf(afterFirst, 'garden.txt').scriptId,
    gardenMdId: scriptOf(afterFirst, 'garden.md').scriptId,
  }
}

function assertAmbiguousGarden(
  board: Awaited<ReturnType<typeof boardNow>>,
  expectedUnmatched: readonly string[],
): void {
  const garden = videoOf(board, 'garden.mp4')
  assert.equal(garden.pairing.status, 'ambiguous')
  assert.equal(garden.pairing.reason, 'multiple_scripts')
  assert.equal(garden.pairing.scriptId, null)
  assert.deepEqual(
    garden.pairing.candidates.map((item) => [item.fileName, item.stem, item.format]),
    [
      ['garden.txt', 'garden', 'txt'],
      ['garden.md', 'garden', 'md'],
    ],
  )
  assert.deepEqual(unmatchedNames(board), expectedUnmatched)
  assert.equal(scriptOf(board, 'garden.txt').content, 'TXT 文案')
  assert.equal(scriptOf(board, 'garden.md').content, '# MD 文案')
  assert.equal(garden.scriptId, null)
}

async function assertAssetRejections(
  target: ScriptPairingTarget,
  upload: UploadedVideo,
  videoId: string,
): Promise<void> {
  const image = await uploadNewAsset(harness.context, target.group, target.project, {
    fileName: 'cover.png',
    contentType: 'image/png',
    bytes: syntheticPng(3),
    name: '合成封面',
    category: 'image',
    purpose: 'reference',
  })
  const wrongType = await pairingRequest(harness, target, '/videos', {
    method: 'POST',
    body: { assetId: image.asset.id, versionId: image.version.versionId, fileName: 'cover.mp4' },
  })
  assertPairingError(wrongType, 422, 'SCRIPT_PAIRING_VIDEO_UNSUPPORTED')
  const badVersion = await pairingRequest(harness, target, '/videos', {
    method: 'POST',
    body: { assetId: upload.asset.id, versionId: 'av_missing', fileName: 'missing.mp4' },
  })
  assertPairingError(badVersion, 404, 'SCRIPT_PAIRING_ASSET_VERSION_UNAVAILABLE')
  const badAsset = await pairingRequest(harness, target, '/videos', {
    method: 'POST',
    body: { assetId: 'ast_missing', versionId: upload.version.versionId, fileName: 'missing.mp4' },
  })
  assertPairingError(badAsset, 404, 'SCRIPT_PAIRING_ASSET_UNAVAILABLE')
  const crossStem = await pairingRequest(harness, target, `/videos/${videoId}/choice`, {
    method: 'POST',
    body: { choice: 'script', scriptId: 'spd_missing' },
  })
  assertPairingError(crossStem, 404, 'SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE')
  const invalidChoice = await pairingRequest(harness, target, `/videos/${videoId}/choice`, {
    method: 'POST',
    body: { choice: 'auto', scriptId: 'spd_x' },
  })
  assertPairingError(invalidChoice, 400, 'SCRIPT_PAIRING_INVALID_INPUT')
}

test('多选原片匹配同名 TXT 与 MD，同名多份待用户选择且不静默覆盖', async () => {
  const { target, gardenId, gardenTxtId, gardenMdId } = await createPairingBoard('match')
  const ambiguous = await boardNow(harness, target)
  assertAmbiguousGarden(ambiguous, ['garden.txt', 'garden.md', 'other.md'])
  assert.equal(ambiguous.videos.length, 2)

  const picked = boardOf(
    await pairingRequest(harness, target, `/videos/${gardenId}/choice`, {
      method: 'POST',
      body: { choice: 'script', scriptId: gardenMdId },
    }),
  )
  const selected = videoOf(picked, 'garden.mp4')
  assert.equal(selected.choice, 'script')
  assert.equal(selected.scriptId, gardenMdId)
  assert.equal(selected.pairing.status, 'selected')
  assert.equal(selected.pairing.reason, 'selected_script')
  assert.equal(selected.pairing.scriptId, gardenMdId)
  assert.deepEqual(unmatchedNames(picked), ['garden.txt', 'other.md'])

  const none = boardOf(
    await pairingRequest(harness, target, `/videos/${selected.videoId}/choice`, {
      method: 'POST',
      body: { choice: 'none' },
    }),
  )
  const noScript = videoOf(none, 'garden.mp4')
  assert.equal(noScript.choice, 'none')
  assert.equal(noScript.scriptId, null)
  assert.equal(noScript.pairing.status, 'none')
  assert.equal(noScript.pairing.reason, 'manual_none')
  assert.equal(noScript.pairing.scriptId, null)
  assert.equal(noScript.pairing.candidates.length, 2)

  const autoAgain = boardOf(
    await pairingRequest(harness, target, `/videos/${gardenId}/choice`, {
      method: 'POST',
      body: { choice: 'auto' },
    }),
  )
  assert.equal(videoOf(autoAgain, 'garden.mp4').pairing.status, 'ambiguous')
  const pickedTxt = boardOf(
    await pairingRequest(harness, target, `/videos/${gardenId}/choice`, {
      method: 'POST',
      body: { choice: 'script', scriptId: gardenTxtId },
    }),
  )
  assert.equal(videoOf(pickedTxt, 'garden.mp4').scriptId, gardenTxtId)
  assert.deepEqual(unmatchedNames(pickedTxt), ['garden.md', 'other.md'])
})

test('同项目异名文案可手选，改名与重开保留手选，切回自动仅按同名匹配', async () => {
  const { target, smallId, gardenMdId } = await createPairingBoard('choice')
  const path = '/videos/' + smallId + '/choice'
  const selected = boardOf(
    await pairingRequest(harness, target, path, {
      method: 'POST',
      body: { choice: 'script', scriptId: gardenMdId },
    }),
  )
  const small = videoOf(selected, 'small.mkv')
  assert.equal(small.pairing.status, 'selected')
  assert.equal(small.pairing.scriptId, gardenMdId)
  assert.deepEqual(small.pairing.candidates, [])
  assertPairingError(
    await pairingRequest(harness, target, '/scripts/' + gardenMdId + '/remove', { method: 'POST' }),
    409,
    'SCRIPT_PAIRING_SCRIPT_IN_USE',
  )
  boardOf(
    await pairingRequest(harness, target, '/scripts/' + gardenMdId + '/rename', {
      method: 'POST',
      body: { fileName: 'updated.md' },
    }),
  )
  const reopened = await boardNow(harness, target)
  assert.equal(videoOf(reopened, 'small.mkv').pairing.scriptId, gardenMdId)
  assert.equal(scriptOf(reopened, 'updated.md').scriptId, gardenMdId)
  const automatic = boardOf(
    await pairingRequest(harness, target, path, { method: 'POST', body: { choice: 'auto' } }),
  )
  assert.equal(videoOf(automatic, 'small.mkv').pairing.status, 'missing')
  assert.ok(unmatchedNames(automatic).includes('updated.md'))
})

test('同名视频与唯一文案不自动配对，重复名称与不支持格式被拒绝且保留原记录', async () => {
  const target = await harness.newTarget('dup')
  for (const [name, seed] of [
    ['solo.mp4', 11],
    ['solo.mov', 12],
  ] as const) {
    assert.equal((await addVideo(harness, target, name, seed)).response.status, 201)
  }
  assert.equal((await addScript(harness, target, 'solo.txt', '同名唯一文案')).status, 201)
  const board = await boardNow(harness, target)
  for (const name of ['solo.mp4', 'solo.mov']) {
    const video = videoOf(board, name)
    assert.equal(video.pairing.status, 'ambiguous')
    assert.equal(video.pairing.reason, 'multiple_videos')
    assert.equal(video.pairing.candidates.length, 1)
  }
  const duplicateVideo = await addVideo(harness, target, 'solo.mp4', 13)
  assertPairingError(duplicateVideo.response, 409, 'SCRIPT_PAIRING_VIDEO_DUPLICATE')
  const duplicateScript = await addScript(harness, target, 'solo.txt', '覆盖文案')
  assertPairingError(duplicateScript, 409, 'SCRIPT_PAIRING_SCRIPT_DUPLICATE')
  const preserved = await boardNow(harness, target)
  assert.equal(preserved.videos.length, 2)
  assert.equal(scriptOf(preserved, 'solo.txt').content, '同名唯一文案')
  const unsupportedVideo = await addVideo(harness, target, 'clip.avi', 14)
  assertPairingError(unsupportedVideo.response, 422, 'SCRIPT_PAIRING_VIDEO_UNSUPPORTED')
  const unsupportedScript = await addScript(harness, target, 'notes.pdf', 'PDF')
  assertPairingError(unsupportedScript, 422, 'SCRIPT_PAIRING_SCRIPT_UNSUPPORTED')
  assert.equal((await boardNow(harness, target)).videos.length, 2)
})

test('文案改名后重新配对，重复改名被拒，使用中的文案不能删除', async () => {
  const target = await harness.newTarget('rename')
  const video = await addVideo(harness, target, 'talk.mp4', 21)
  assert.equal(video.response.status, 201)
  assert.equal((await addScript(harness, target, 'old.txt', '旧名文案')).status, 201)
  assert.equal((await addScript(harness, target, 'other.md', '另一份')).status, 201)
  const before = await boardNow(harness, target)
  const talk = videoOf(before, 'talk.mp4')
  assert.equal(talk.pairing.status, 'missing')
  assert.deepEqual(unmatchedNames(before), ['old.txt', 'other.md'])
  const oldId = scriptOf(before, 'old.txt').scriptId
  const renamed = boardOf(
    await pairingRequest(harness, target, `/scripts/${oldId}/rename`, {
      method: 'POST',
      body: { fileName: 'talk.md' },
    }),
  )
  const paired = videoOf(renamed, 'talk.mp4')
  assert.equal(paired.pairing.status, 'auto_matched')
  assert.equal(paired.pairing.scriptId, oldId)
  assert.equal(scriptOf(renamed, 'talk.md').format, 'md')
  assert.deepEqual(unmatchedNames(renamed), ['other.md'])
  const duplicate = await pairingRequest(harness, target, `/scripts/${oldId}/rename`, {
    method: 'POST',
    body: { fileName: 'other.md' },
  })
  assertPairingError(duplicate, 409, 'SCRIPT_PAIRING_SCRIPT_DUPLICATE')
  const unsupported = await pairingRequest(harness, target, `/scripts/${oldId}/rename`, {
    method: 'POST',
    body: { fileName: 'talk.pdf' },
  })
  assertPairingError(unsupported, 422, 'SCRIPT_PAIRING_SCRIPT_UNSUPPORTED')
  const selected = boardOf(
    await pairingRequest(harness, target, `/videos/${paired.videoId}/choice`, {
      method: 'POST',
      body: { choice: 'script', scriptId: oldId },
    }),
  )
  assert.equal(videoOf(selected, 'talk.mp4').pairing.status, 'selected')
  const inUse = await pairingRequest(harness, target, `/scripts/${oldId}/remove`, {
    method: 'POST',
  })
  assertPairingError(inUse, 409, 'SCRIPT_PAIRING_SCRIPT_IN_USE')
  const freeId = scriptOf(selected, 'other.md').scriptId
  const removed = boardOf(
    await pairingRequest(harness, target, `/scripts/${freeId}/remove`, { method: 'POST' }),
  )
  assert.equal(removed.scripts.length, 1)
  assert.equal(videoOf(removed, 'talk.mp4').pairing.status, 'selected')
})

test('原片缺稿时保存手稿，请求校验与素材归属被严格核对', async () => {
  const target = await harness.newTarget('manuscript')
  const upload = await uploadSyntheticVideo(harness, target, 'draft.mp4', 31)
  const added = boardOf(
    await pairingRequest(harness, target, '/videos', {
      method: 'POST',
      body: { assetId: upload.asset.id, versionId: upload.version.versionId, fileName: 'draft.mp4' },
    }),
    201,
  )
  const video = videoOf(added, 'draft.mp4')
  assert.equal(video.sha256, upload.sha256)
  assert.equal(video.byteSize, upload.bytes.length)
  assert.equal(video.pairing.status, 'missing')
  const saved = boardOf(
    await pairingRequest(harness, target, `/videos/${video.videoId}/manuscript`, {
      method: 'POST',
      body: { text: '口述手稿：先讲标题，再讲结论。' },
    }),
  )
  assert.equal(videoOf(saved, 'draft.mp4').manuscript, '口述手稿：先讲标题，再讲结论。')
  assert.equal(videoOf(saved, 'draft.mp4').pairing.status, 'missing')
  const invalid = await pairingRequest(harness, target, `/videos/${video.videoId}/manuscript`, {
    method: 'POST',
    body: { text: '手稿', extra: true },
  })
  assertPairingError(invalid, 400, 'SCRIPT_PAIRING_INVALID_INPUT')
  boardOf(
    await pairingRequest(harness, target, '/videos/' + video.videoId + '/manuscript', {
      method: 'POST',
      body: { text: '' },
    }),
  )
  assert.equal(videoOf(await boardNow(harness, target), 'draft.mp4').manuscript, '')
  await assertAssetRejections(target, upload, video.videoId)
})

test('原片配稿仅限 CY 工作台并隔离项目与只读成员', async () => {
  const { target, gardenId, gardenMdId } = await createPairingBoard('perm')
  const viewer = await harness.addViewer(target)
  const read = await pairingRequest(harness, target, '', { cookie: viewer.cookie })
  assert.equal(read.status, 200)
  assert.equal(boardOf(read).videos.length, 2)
  const write = await pairingRequest(harness, target, '/scripts', {
    method: 'POST',
    cookie: viewer.cookie,
    body: { fileName: 'viewer.txt', content: '只读' },
  })
  assert.equal(write.status, 403)
  const transcribe = await pairingRequest(harness, target, `/videos/${gardenId}/transcriptions`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: transcribeBody(),
  })
  assert.equal(transcribe.status, 403)
  const anonymous = await harness.request(pairingPath(target, ''), {})
  assert.equal(anonymous.status, 401)

  const other = await createNamedProject(harness.context, target.group, '另一个配稿项目')
  const otherTarget: ScriptPairingTarget = { group: target.group, project: other }
  const empty = await boardNow(harness, otherTarget)
  assert.equal(empty.videos.length, 0)
  assert.equal(empty.scripts.length, 0)
  const otherDocument = boardOf(await addScript(harness, otherTarget, 'other.txt', '其他项目'), 201)
    .scripts[0]
  assert.ok(otherDocument)
  assertPairingError(
    await pairingRequest(harness, target, '/videos/' + gardenId + '/choice', {
      method: 'POST',
      body: { choice: 'script', scriptId: otherDocument.scriptId },
    }),
    404,
    'SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE',
  )
  const hiddenVideo = await pairingRequest(harness, otherTarget, `/videos/${gardenId}/choice`, {
    method: 'POST',
    body: { choice: 'none' },
  })
  assertPairingError(hiddenVideo, 404, 'SCRIPT_PAIRING_VIDEO_NOT_FOUND')
  const hiddenScript = await pairingRequest(harness, otherTarget, `/scripts/${gardenMdId}/rename`, {
    method: 'POST',
    body: { fileName: 'stolen.md' },
  })
  assertPairingError(hiddenScript, 404, 'SCRIPT_PAIRING_SCRIPT_NOT_FOUND')

  const icTarget = await harness.newTarget('noncy', 'ic')
  const forbidden = await pairingRequest(harness, icTarget, '')
  assertPairingError(forbidden, 403, 'SCRIPT_PAIRING_WORKBENCH_FORBIDDEN')
})
