import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import {
  approveStage,
  createEditFixture,
  editOf,
  editRequest,
  assertEditError,
  type EditApprovalTarget,
  type EditArtifactView,
} from './edit-approval-http-flow.mts'
import { editorStateOf, initEditor, requestEditor, saveEditorRevision } from './editor-http-flow.mts'
import { analysisOf, INITIAL_SUBTITLES, REVISED_SUBTITLES } from './editor-pause-http-setup.mts'
import { ffmpegPathForTests } from './hypit-fixtures.mts'
import { speechAnalysisEvidence } from './mp-006-analysis-fixtures.mts'
import type { PermissionContext } from './permissions-http-flow.mts'

function spoken(seconds: number) {
  const dir = mkdtempSync(join(tmpdir(), 'cy-speech-'))
  const path = join(dir, 'source.mp4')
  try {
    execFileSync(
      ffmpegPathForTests(),
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=blue:size=160x90:rate=30:duration=' + seconds,
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=' + seconds,
        '-vf',
        "drawbox=color=red:t=fill:enable='gte(t,4)'",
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

async function analyse(
  ctx: PermissionContext,
  env: ApiHttpTestEnvironment,
  { group, project }: EditApprovalTarget,
  seconds: number,
) {
  const evidence = speechAnalysisEvidence()
  const durationMs = seconds * 1000
  const audio = evidence.audio as { original: { durationMs: number }; normalized: { durationMs: number } }
  audio.original.durationMs = durationMs
  audio.normalized.durationMs = durationMs
  const simulator = env.modelsSimulator!
  simulator.setAnalysisScenario({ durationMs, evidence })
  try {
    return analysisOf(
      await requestEditor(ctx, group, project.id, '/pause-trim/analyses', { method: 'POST', body: {} }),
    )
  } finally {
    simulator.setAnalysisScenario(undefined)
  }
}

async function setup(ctx: PermissionContext, env: ApiHttpTestEnvironment, seconds: number) {
  const {
    target,
    snapshot,
    proposalId,
    asset: image,
  } = await createEditFixture(ctx, 'cut' + Math.round(seconds * 10))
  const { group, project } = target
  const video = await uploadNewAsset(ctx, group, project, {
    fileName: 'spoken.mp4',
    contentType: 'video/mp4',
    name: '合成口播',
    bytes: spoken(seconds),
    category: 'video',
    purpose: 'source',
  })
  const source = { assetId: video.asset.id, versionId: video.version.versionId }
  editorStateOf(
    await initEditor(ctx, target, {
      source,
      width: 160,
      height: 90,
      fps: 30,
      frameCount: Math.round(seconds * 30),
      subtitles: INITIAL_SUBTITLES,
    }),
    201,
  )
  const analysis = await analyse(ctx, env, target, seconds)
  const point = analysis.cutPoints[0]!
  assert.deepEqual([point.status, point.fromFrame, point.toFrame], ['pending', 51, 114])
  const pauseTrim = { enabled: true, analysisId: analysis.analysisId, confirmedCutPointIds: [point.id] }
  const save = async (expectedRevision: number, subtitles = INITIAL_SUBTITLES) =>
    editorStateOf(
      await saveEditorRevision(ctx, target, { expectedRevision, subtitles, pauseTrim, replacements: [] }),
      201,
    )
  await save(0)
  const create = (original: unknown) =>
    editRequest(ctx, target, '', {
      method: 'POST',
      body: { animationSnapshotId: snapshot.snapshotId, proposalId, original },
    })
  return {
    target,
    create,
    source,
    save,
    point,
    pauseTrim,
    image,
    original: { version: 2, ...source, editorRevision: 1 },
  }
}

export async function twelveSecondApproval(ctx: PermissionContext, env: ApiHttpTestEnvironment) {
  const { create, source, original } = await setup(ctx, env, 12)
  const raw = editOf(await create({ version: 1, ...source }), 201)
  assert.equal(raw.sampleRange.endFrame, 360)
  const trimmed = editOf(await create(original), 201)
  assert.equal(trimmed.sampleRange.endFrame, 297)
  assert.equal(trimmed.timeline.frames, 297)
  assertEditError(await create({ ...original, editorRevision: 8 }), 409, 'EDIT_EDITOR_REVISION_MISMATCH')
  assertEditError(
    await create({ ...original, range: { startSeconds: 0, endSeconds: 9 } }),
    422,
    'EDIT_ORIGINAL_INVALID',
  )
  assertEditError(await create({ ...original, cuts: [] }), 400, 'EDIT_APPROVAL_INVALID_INPUT')
}

async function decoded(artifact: EditArtifactView, frames: number, marker: number) {
  assert.ok(artifact.playback)
  const url = new URL(artifact.playback.url)
  assert.equal(url.hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.status, 200)
  const input = Buffer.from(await response.arrayBuffer())
  const decode = (args: string[]) =>
    execFileSync(ffmpegPathForTests(), ['-nostdin', '-v', 'error', '-i', 'pipe:0', ...args, 'pipe:1'], {
      input,
      timeout: 15000,
      maxBuffer: 12 * 1024 * 1024,
    })
  const video = decode(['-an', '-pix_fmt', 'gray', '-f', 'rawvideo'])
  const voice = decode(['-vn', '-ar', '8000', '-ac', '1', '-f', 's16le'])
  assert.equal(video.length, frames * 160 * 90)
  assert.ok(Math.abs(voice.length / 16000 - frames / 30) < 0.05)
  const pixel = (frame: number) => video[frame * 160 * 90 + 80 * 160 + 4]!
  assert.ok(pixel(marker - 1) < 50 && pixel(marker) > 50)
  const peak = (time: number) => {
    const offset = Math.floor(time * 8000)
    let max = 0
    for (let i = offset; i < offset + 800; i++) max = Math.max(max, Math.abs(voice.readInt16LE(i * 2)))
    return max
  }
  assert.ok(peak(marker / 30 - 0.15) < 100)
  assert.ok(peak(marker / 30 + 0.1) > 500)
  return video
}

function selection(edit: ReturnType<typeof editOf>) {
  return (
    edit.binding as {
      original?: {
        editorRevision: number
        editorDigest: string
        subtitleDigest: string
        removedFrames: number
        cutPointIds: string[]
      }
    }
  ).original!
}

function captions(item: EditArtifactView) {
  return (item as EditArtifactView & { subtitleSrt: string }).subtitleSrt
}

async function verifyArchivedCut(ctx: PermissionContext, target: EditApprovalTarget, fullText: string) {
  const history =
    '/v1/workbench/workspaces/' +
    target.group.workspaceId +
    '/workbenches/cy/projects/' +
    target.project.id +
    '/history'
  const cookie = target.group.account.cookie
  const list = await ctx.client.request(history, { cookie })
  assert.ok(!list.text.includes('后段口播'))
  const [entry] = (list.body as { history: { entries: { historyId: string; versionNo: number }[] } }).history
    .entries
  const archived = await ctx.client.request(
    history + '/' + entry!.historyId + '/fulltext/' + entry!.versionNo,
    { cookie },
  )
  assert.equal(archived.status, 200, archived.text)
  assert.equal((archived.body as { text: string }).text, fullText)
}
export async function approvedCut(ctx: PermissionContext, env: ApiHttpTestEnvironment, seconds: number) {
  const { create, target, original, point, save } = await setup(ctx, env, seconds)
  const long = seconds > 14.1
  const range = long ? { range: { startSeconds: 1, endSeconds: 11 } } : {}
  const selected = { ...original, ...range }
  const edit = editOf(await create(selected), 201)
  const frames = Math.round(seconds * 30) - 63
  assert.equal(edit.timeline.frames, frames)
  const locked = selection(edit)
  assert.equal(locked.editorRevision, 1)
  assert.equal(locked.removedFrames, 63)
  assert.deepEqual(locked.cutPointIds, [point.id])
  assert.match(locked.editorDigest, /^[a-f0-9]{64}$/)
  const approve = (body: Record<string, unknown>) => approveStage(ctx, target, edit.editId, body)
  const sample = editOf(await approve({ stage: 'screenshots', slot: 'B', version: 1 }))
  assert.ok(sample.sample)
  const clip = await decoded(sample.sample, long ? 300 : frames, long ? 27 : 57)
  const fullText =
    '1\n00:00:00,000 --> 00:00:01,000\n开场口播\n\n2\n00:00:02,233 --> 00:00:03,233\n后段口播\n'
  assert.equal(captions(sample.sample), long ? '1\n00:00:01,233 --> 00:00:02,233\n后段口播\n' : fullText)
  await save(1, REVISED_SUBTITLES)
  const finish = { stage: 'sample', version: sample.version }
  const final = editOf(await approve(finish))
  assert.ok(final.final)
  const movie = await decoded(final.final, frames, 57)
  const offset = edit.sampleRange.startFrame * 160 * 90
  assert.ok(clip.equals(movie.subarray(offset, offset + clip.length)))
  assert.equal(captions(final.final), fullText)
  await verifyArchivedCut(ctx, target, fullText)
  assert.equal(final.final.screenshotSnapshotDigest, sample.sample.screenshotSnapshotDigest)
  const next = editOf(
    await editRequest(ctx, target, '/' + edit.editId + '/revise', {
      method: 'POST',
      body: { version: final.version, original: { ...selected, editorRevision: 2 } },
    }),
  )
  assert.equal(next.stage, 'screenshots')
  assert.equal(next.sample, null)
  assert.equal(next.final, null)
  assert.deepEqual(
    next.approvals.map((a) => a.status),
    ['invalidated', 'invalidated'],
  )
  assert.equal(selection(next).editorRevision, 2)
  assert.notEqual(selection(next).subtitleDigest, locked.subtitleDigest)
  assert.equal((await approve(finish)).status, 409)
}

export async function guardCut(ctx: PermissionContext, env: ApiHttpTestEnvironment) {
  const { target, create, original, pauseTrim, image } = await setup(ctx, env, 7)
  const other = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'other.mp4',
    contentType: 'video/mp4',
    name: '不同原片',
    bytes: spoken(6),
    category: 'video',
    purpose: 'source',
  })
  const foreign = { ...original, assetId: other.asset.id, versionId: other.version.versionId }
  assertEditError(await create(foreign), 409, 'EDIT_EDITOR_REVISION_MISMATCH')
  const before = editOf(await create(original), 201)
  const change = (version: number, input: unknown) =>
    editRequest(ctx, target, '/' + before.editId + '/revise', {
      method: 'POST',
      body: { version, original: input },
    })
  const raw = { version: 1, assetId: original.assetId, versionId: original.versionId }
  assertEditError(
    await change(1, { ...foreign, version: 1, editorRevision: undefined }),
    409,
    'EDIT_EDITOR_REVISION_MISMATCH',
  )
  editorStateOf(
    await saveEditorRevision(ctx, target, {
      expectedRevision: 1,
      subtitles: INITIAL_SUBTITLES,
      replacements: [],
      pauseTrim: { enabled: false },
    }),
    201,
  )
  assertEditError(await create({ ...original, editorRevision: 2 }), 422, 'EDIT_ORIGINAL_INVALID')
  const replacement = {
    fromFrame: 0,
    toFrame: 30,
    assetId: image.asset.id,
    versionId: image.version.versionId,
  }
  editorStateOf(
    await saveEditorRevision(ctx, target, {
      expectedRevision: 2,
      subtitles: INITIAL_SUBTITLES,
      replacements: [replacement],
      pauseTrim,
    }),
    201,
  )
  assertEditError(await create({ ...original, editorRevision: 3 }), 422, 'EDIT_ORIGINAL_INVALID')
  const uncut = editOf(await change(1, raw))
  assert.equal(uncut.timeline.frames, 210)
  const restored = editOf(await change(uncut.version, original))
  assert.equal(restored.timeline.frames, 147)
  assert.equal(selection(restored).editorRevision, 1)
}
