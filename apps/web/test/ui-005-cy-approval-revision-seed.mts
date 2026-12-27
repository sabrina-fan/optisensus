import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromiumPathForTests, ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import {
  INITIAL_SUBTITLES,
  REVISED_SUBTITLES,
  analysisOf,
} from '../../api/test/support/editor-pause-http-setup.mts'
import { speechAnalysisEvidence } from '../../api/test/support/mp-006-analysis-fixtures.mts'
import { startPauseWebServices, type PauseWebServices } from './support/editor-pause-web-services.mts'
import { animationTemplateSnapshot, createExternalTemplate } from './support/animation-web-services.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'

export async function startApprovalRuntime() {
  const prior = process.env.HYPIT_CHROMIUM_PATH
  process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
  try {
    return await startPauseWebServices()
  } finally {
    if (prior === undefined) delete process.env.HYPIT_CHROMIUM_PATH
    else process.env.HYPIT_CHROMIUM_PATH = prior
  }
}

async function spokenVideo() {
  const dir = await mkdtemp(join(tmpdir(), 'cy-approval-'))
  const file = join(dir, 'speech.mp4')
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
        'testsrc2=size=160x90:rate=30:duration=16',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=320:duration=16',
        '-af',
        "volume=0:enable='between(t,1.5,4)'",
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        file,
      ],
      { timeout: 18000 },
    )
    return await readFile(file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function post(s: PauseWebServices, path: string, data: unknown) {
  const base =
    s.apiBase + '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.projectId
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { cookie: s.cookie, 'content-type': 'application/json' },
    body: JSON.stringify(data),
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  })
  const body: unknown = await response.json()
  assert.ok(response.ok, path + ' ' + response.status + ' ' + String((body as { code?: string }).code))
  return { status: response.status, body, text: '' }
}

async function prepareLayouts(s: PauseWebServices) {
  const name = '口播停顿核验'
  const template = await createExternalTemplate(s, { name, snapshot: animationTemplateSnapshot(name) })
  const asset = { assetId: s.imageAssetId, versionId: s.imageVersionId }
  await post(s, '/animations/snapshots', {
    template,
    asset,
    output: { width: 160, height: 90, fps: 2, frames: 20 },
  })
  const { body } = await post(s, '/reference-proposals/layout-proposals', {
    layoutKey: 'index-board',
    requestKey: 'web-editor-approval',
  })
  const { proposal } = body as { proposal: { proposalId: string } }
  await post(s, '/reference-proposals/proposals/' + encodeURIComponent(proposal.proposalId) + '/activate', {})
}

async function confirmedTrim(s: PauseWebServices) {
  const evidence = speechAnalysisEvidence()
  const audio = evidence.audio as Record<string, { durationMs: number }>
  for (const track of Object.values(audio)) track.durationMs = 16000
  s.modelsSimulator.setAnalysisScenario({ durationMs: 16000, evidence })
  try {
    const analysis = analysisOf(await post(s, '/editor/pause-trim/analyses', {}))
    const point = analysis.cutPoints[0]
    assert.ok(point)
    assert.deepEqual([point.fromFrame, point.toFrame], [51, 114])
    return { enabled: true, analysisId: analysis.analysisId, confirmedCutPointIds: [point.id] }
  } finally {
    s.modelsSimulator.setAnalysisScenario(undefined)
  }
}

export async function seedApproval(s: PauseWebServices) {
  await prepareLayouts(s)
  const { assetId, versionId } = await uploadCyAsset(s.apiBase, s.cookie, s.workspaceId, s.projectId, {
    bytes: await spokenVideo(),
    fileName: 'spoken.mp4',
    name: '风景口播',
    contentType: 'video/mp4',
    category: 'video',
    purpose: 'source',
  })
  const source = { assetId, versionId }
  await post(s, '/editor/init', {
    source,
    width: 160,
    height: 90,
    fps: 30,
    frameCount: 480,
    subtitles: INITIAL_SUBTITLES,
  })
  const pauseTrim = await confirmedTrim(s)
  for (const [expectedRevision, subtitles] of [INITIAL_SUBTITLES, REVISED_SUBTITLES].entries()) {
    await post(s, '/editor/revisions', { expectedRevision, subtitles, pauseTrim, replacements: [] })
  }
  return source
}
