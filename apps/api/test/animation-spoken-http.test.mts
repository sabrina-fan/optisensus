import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { requestAnimation } from './support/animation-http-flow.mts'
import { assetsPath, createGroupProject, referenceOf, uploadNewAsset } from './support/assets-http-flow.mts'
import { editorStateOf, initEditor, requestEditor, saveEditorRevision } from './support/editor-http-flow.mts'
import { downloadExportItem, exportOf, itemOf, probeVideoBytes } from './support/editor-delivery-fixtures.mts'
import { ffmpegPathForTests } from './support/hypit-fixtures.mts'
import {
  addScript,
  boardOf,
  pairingRequest,
  startScriptPairingHarness,
  transcribeBody,
  videoOf,
  type ScriptPairingHarness,
  type ScriptPairingTarget,
} from './support/script-pairing-harness.mts'
import { INITIAL_SUBTITLES, type PauseAnalysisView } from './support/editor-pause-http-setup.mts'

let h: ScriptPairingHarness
let target: ScriptPairingTarget
let videoId: string
let referencePath: string

function sourceBytes() {
  const dir = mkdtempSync(join(tmpdir(), 'cy-spoken-'))
  const path = join(dir, 'spoken.mp4')
  try {
    execFileSync(
      ffmpegPathForTests(),
      [
        '-v',
        'error',
        '-nostdin',
        '-f',
        'lavfi',
        '-i',
        'color=blue:size=360x640:rate=30:duration=6',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=6',
        '-af',
        "volume=0:enable='between(t,1.5,4)'",
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        path,
      ],
      { timeout: 20000 },
    )
    return readFileSync(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function syntheticTranscript() {
  const sentences = INITIAL_SUBTITLES.map(({ text, fromFrame, toFrame }, index) => ({
    index,
    text,
    simplifiedText: text,
    normalizedText: text,
    beginMs: Math.round((fromFrame * 1000) / 30),
    endMs: Math.round((toFrame * 1000) / 30),
    timingGap: false,
    timingReason: null,
    words: [],
  }))
  const text = sentences.map((s) => s.text).join('\n')
  h.simulator.setSpeechScenario({
    timeline: {
      schemaVersion: '1.0',
      text,
      simplifiedText: text,
      normalizedText: text.replace('\n', ''),
      sentences,
      timingGaps: sentences.map(({ index, text }) => ({
        sentenceIndex: index,
        wordIndex: null,
        reason: 'word_timestamps_missing',
        text,
      })),
      sentenceCount: 2,
      wordCount: 0,
      gapCount: 2,
      repeatedLinesPreserved: true,
    },
  })
}

async function readyDraft() {
  const fileName = 'spoken.mp4'
  const owner = await createGroupProject(h.context, target.group, '合成口播库')
  const upload = await uploadNewAsset(h.context, target.group, owner, {
    fileName,
    contentType: 'video/mp4',
    bytes: sourceBytes(),
    name: '合成口播',
    category: 'video',
    purpose: 'source',
  })
  const source = { assetId: upload.asset.id, versionId: upload.version.versionId }
  const path = assetsPath(target.group, target.project.id) + '/' + source.assetId + '/references'
  const ref = referenceOf(
    await h.context.client.request(path, { method: 'POST', cookie: target.group.account.cookie, body: {} }),
    201,
  )
  referencePath = path + '/' + ref.id
  const init = await initEditor(h.context, target, {
    source,
    width: 360,
    height: 640,
    fps: 30,
    frameCount: 180,
    subtitles: INITIAL_SUBTITLES,
  })
  assert.equal(editorStateOf(init, 201).currentRevision, 0)
  const added = await pairingRequest(h, target, '/videos', { method: 'POST', body: { ...source, fileName } })
  const video = videoOf(boardOf(added, 201), fileName)
  assert.equal(video.pairing.status, 'missing')
  syntheticTranscript()
  const prefix = '/videos/' + video.videoId
  boardOf(
    await pairingRequest(h, target, prefix + '/transcriptions', { method: 'POST', body: transcribeBody() }),
    202,
  )
  const ready = boardOf(await pairingRequest(h, target, prefix + '/draft/refresh', { method: 'POST' }))
  const draft = videoOf(ready, fileName).draft
  assert.equal(draft?.status, 'ready')
  assert.equal(draft.revision, 0)
  return video.videoId
}

before(async () => {
  h = await startScriptPairingHarness()
  target = await h.newTarget('cyspoken')
  videoId = await readyDraft()
})
after(async () => {
  await h?.close()
})

function prepare(trim: boolean, extra: Record<string, unknown> = {}, cookie = target.group.account.cookie) {
  return requestAnimation(h.context, target.group, target.project.id, '/spoken/prepare', {
    method: 'POST',
    cookie,
    body: { videoId, draftRevision: 0, expectedRevision: 0, trim, ...extra },
  })
}
function count(path: string) {
  return h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/' + path).length
}
async function prepared(trim: boolean) {
  const response = await prepare(trim)
  assert.equal(response.status, 200, response.text)
  const { spoken, analysis } = response.body as {
    spoken: {
      videoId: string
      revision: number
      draftRevision: number
      trim: boolean
      timeline: { frames: number }
      sentences: { text: string }[]
    }
    analysis: PauseAnalysisView | null
  }
  assert.equal(spoken.videoId, videoId)
  assert.equal(spoken.revision, 0)
  assert.equal(spoken.draftRevision, 0)
  assert.equal(spoken.trim, trim)
  assert.equal(spoken.timeline.frames, 180)
  assert.deepEqual(
    spoken.sentences.map((s) => s.text),
    ['开场口播', '后段口播'],
  )
  const state = editorStateOf(await requestEditor(h.context, target.group, target.project.id, ''), 200)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.active?.summary.frameCount, 180)
  assert.equal(state.active?.summary.audio.preserved, true)
  return analysis
}
test('CY-003 关闭长气口保留无稿原声全长和两句，不提交分析', async () => {
  assert.equal(await prepared(false), null)
  assert.equal(count('analyses'), 0)
  assert.equal(count('transcriptions'), 1)
})
async function assertOutput(revision: number, frames: number) {
  const ctx = h.context
  const { group, project } = target
  const exported = exportOf(
    await requestEditor(ctx, group, project.id, '/exports', { method: 'POST', body: { revision } }),
    201,
  )
  assert.equal(exported.revision, revision)
  const item = itemOf(exported, 'video')
  const result = await downloadExportItem(ctx, group, {
    projectId: project.id,
    exportId: exported.id,
    itemId: item.id,
  })
  const probe = await probeVideoBytes(result.bytes)
  assert.equal(probe.video.frames, frames)
  assert.equal(probe.hasAudio, true)
  assert.ok(Math.abs(probe.duration - frames / 30) < 0.1)
  const pcm = execFileSync(
    ffmpegPathForTests(),
    ['-v', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
    { input: result.bytes, timeout: 15000 },
  )
  const peak = (second: number) => {
    let max = 0
    for (let i = second * 8000; i < (second + 0.1) * 8000; i++)
      max = Math.max(max, Math.abs(pcm.readInt16LE(2 * i)))
    return max
  }
  assert.ok(peak(1) > 500)
  assert.equal(peak(3) > 500, revision === 1)
}

test('CY-003 拒绝越权、旧修订、未知原片及夹带剪点，不触发计费', async () => {
  const viewer = await h.addViewer(target)
  assert.equal((await prepare(true, {}, viewer.cookie)).status, 403)
  assert.equal((await prepare(true, { draftRevision: 1 })).status, 409)
  assert.equal((await prepare(true, { expectedRevision: 1 })).status, 409)
  assert.equal((await prepare(true, { videoId: 'spv_unknown' })).status, 404)
  assert.equal((await prepare(true, { confirmedCutPointIds: ['ptc_1_1700_3800'] })).status, 400)
  const other = await h.newTarget('cyspokenother')
  const cross = await requestAnimation(h.context, other.group, other.project.id, '/spoken/prepare', {
    method: 'POST',
    body: { videoId, draftRevision: 0, expectedRevision: 0, trim: true },
  })
  assert.equal(cross.status, 404)
  const paired = boardOf(await addScript(h, target, 'spoken.txt'), 201)
  assert.equal(videoOf(paired, 'spoken.mp4').pairing.status, 'auto_matched')
  assert.equal((await prepare(true)).status, 409)
  const chosen = boardOf(
    await pairingRequest(h, target, '/videos/' + videoId + '/choice', {
      method: 'POST',
      body: { choice: 'none' },
    }),
  )
  assert.equal(videoOf(chosen, 'spoken.mp4').pairing.status, 'none')
  assert.equal(count('analyses'), 0)
})

test('CY-003 开启只建议，重试复用，人工确认后才缩短有声成片', async () => {
  const analysis = await prepared(true)
  assert.ok(analysis)
  assert.deepEqual(
    analysis.cutPoints.map((c) => [c.fromFrame, c.toFrame, c.status]),
    [[51, 114, 'pending']],
  )
  await h.env.restart()
  h.context.client = createApiClient(h.env.base)
  assert.deepEqual(await prepared(true), analysis)
  assert.equal(await prepared(false), null)
  assert.equal(count('analyses'), 1)
  assert.equal(count('transcriptions'), 1)

  await assertOutput(0, 180)
  const saved = await saveEditorRevision(h.context, target, {
    expectedRevision: 0,
    replacements: [],
    subtitles: INITIAL_SUBTITLES,
    pauseTrim: {
      enabled: true,
      analysisId: analysis.analysisId,
      confirmedCutPointIds: [analysis.cutPoints[0]!.id],
    },
  })
  const active = editorStateOf(saved, 201).active
  assert.equal(active?.summary.frameCount, 117)
  assert.equal(active?.preview.frameCount, 117)
  assert.equal(active?.summary.subtitles[1]?.outputFromFrame, 67)
  await assertOutput(1, 117)
  assert.equal((await prepare(true, { expectedRevision: 1 })).status, 409)
  assert.equal(count('analyses'), 1)
})

test('CY-003 原片引用撤回后拒绝返回已缓存建议，不再签发读取或分析', async () => {
  const ctx = h.context
  const state = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  const revision = state.active!.revision
  const reset = await saveEditorRevision(ctx, target, {
    expectedRevision: revision,
    replacements: [],
    subtitles: INITIAL_SUBTITLES,
    pauseTrim: { enabled: false },
  })
  assert.equal(editorStateOf(reset, 201).active?.summary.frameCount, 180)
  const body = { expectedRevision: revision + 1 }
  assert.equal((await prepare(true, body)).status, 200)
  const removed = await ctx.client.request(referencePath, {
    method: 'DELETE',
    cookie: target.group.account.cookie,
  })
  assert.equal(removed.status, 200)
  const before = h.env.platform.readGrants.length
  assert.equal((await prepare(true, body)).status, 404)
  assert.equal((await prepare(false, body)).status, 404)
  assert.equal(h.env.platform.readGrants.length, before)
  assert.equal(count('analyses'), 1)
})
