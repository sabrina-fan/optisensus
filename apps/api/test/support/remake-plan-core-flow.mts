import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemakeScenario } from './remake-http-harness-types.mts'
import { assertNoPlanLeaks, type RemakePlanHarness } from './remake-plan-http-harness.mts'

function inspectZip(bytes: Buffer) {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-rmp-zip-'))
  try {
    const zipPath = join(dir, 'export.zip')
    writeFileSync(zipPath, bytes)
    const outDir = join(dir, 'out')
    execFileSync('unzip', ['-q', zipPath, '-d', outDir], { stdio: 'ignore' })
    const names = execFileSync('zipinfo', ['-1', zipPath], { encoding: 'utf8' })
      .trim()
      .split(/\r?\n/u)
      .filter(Boolean)
    return {
      names,
      manifest: JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8')) as Record<string, unknown>,
      review: JSON.parse(readFileSync(join(outDir, 'project/remake-review.json'), 'utf8')) as Record<
        string,
        unknown
      >,
      remakeMap: JSON.parse(readFileSync(join(outDir, 'project/remake-map.json'), 'utf8')) as Record<
        string,
        unknown
      >,
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function createAndReconcilePlan(h: RemakePlanHarness, sc: RemakeScenario, referenceId: string) {
  h.seedSpeechProfiles(sc.group.namespace)
  h.modelSimulator.setAnalysisOutcome('speech')
  const created = await h.planReq(sc, '', {
    method: 'POST',
    body: {
      requestKey: 'plan-core-1',
      referenceId,
      name: '核心复刻',
      speechProfileKey: 'speech-analysis-default',
    },
  })
  assert.equal(created.status, 201, created.text)
  assertNoPlanLeaks(created)
  const detail = created.body as {
    plan: { planId: string; analysisStatus: string; activeAnalysisId: string | null }
    version: { snapshot: { shots: unknown[] } }
  }
  assert.equal(detail.version.snapshot.shots.length, 3)
  assert.equal(detail.plan.analysisStatus, 'analyzing')
  assert.ok(detail.plan.activeAnalysisId)
  const reconciled = await h.planReq(sc, `/${detail.plan.planId}/analysis/reconcile`, {
    method: 'POST',
    body: {},
  })
  assert.equal(reconciled.status, 200, reconciled.text)
  const recPlan = (
    reconciled.body as {
      plan: { analysisStatus: string; analysis: { sound: { voiceAudit: { speechRate: number | null } } } }
    }
  ).plan
  assert.equal(recPlan.analysisStatus, 'ready')
  assert.equal(recPlan.analysis.sound.voiceAudit.speechRate, 4.55)
  return detail.plan.planId
}

async function approveAllShots(h: RemakePlanHarness, sc: RemakeScenario, planId: string): Promise<number> {
  let latestVer = 1
  for (const idx of [0, 1, 2]) {
    const rev = await h.planReq(sc, `/${planId}/shots/${idx}/review`, {
      method: 'POST',
      body: { expectedVersion: latestVer, status: 'approved', note: `ok-${idx}` },
    })
    assert.equal(rev.status, 200, rev.text)
    latestVer = (rev.body as { plan: { latestVersion: number } }).plan.latestVersion
  }
  return latestVer
}

function assertReplacementState(
  vNext: {
    version: {
      snapshot: {
        shots: {
          source: { sourceVersionId: string }
          replacement: { versionId: string } | null
          review: { status: string }
        }[]
      }
    }
  },
  lockedVersionId: string,
  repVersionId: string,
): void {
  const shots = vNext.version.snapshot.shots
  assert.equal(shots[0]!.replacement, null)
  assert.equal(shots[0]!.source.sourceVersionId, lockedVersionId)
  assert.equal(shots[0]!.review.status, 'approved')
  assert.equal(shots[1]!.replacement?.versionId, repVersionId)
  assert.equal(shots[1]!.review.status, 'pending')
  assert.equal(shots[2]!.source.sourceVersionId, lockedVersionId)
  assert.equal(shots[2]!.review.status, 'approved')
}

async function reviewSwitchAndReplace(input: {
  h: RemakePlanHarness
  sc: RemakeScenario
  planId: string
  assetId: string
  lockedVersionId: string
  multiShotBytes: Buffer
  replacementPngBytes: Buffer
}) {
  const { h, sc, planId } = input
  const latestVer = await approveAllShots(h, sc, planId)
  const nextRef = await h.uploadMedia(sc, {
    fileName: 'ref-v2.mp4',
    contentType: 'video/mp4',
    bytes: Buffer.concat([input.multiShotBytes, Buffer.from('\0')]),
    category: 'video',
    purpose: 'reference',
    assetId: input.assetId,
  })
  assert.equal((await h.replaceCurrentVersion(sc, input.assetId, nextRef.version.sha256)).status, 200)
  const repPng = await h.uploadMedia(sc, {
    fileName: 'shot2.png',
    contentType: 'image/png',
    bytes: input.replacementPngBytes,
    category: 'image',
    purpose: 'reference',
  })
  const replacement = {
    assetId: repPng.asset.id,
    versionId: repPng.version.versionId,
    objectVersion: repPng.version.versionId,
    sha256: repPng.version.sha256,
    contentType: 'image/png',
    fileName: 'shot2.png',
    kind: 'image',
  }
  const patched = await h.planReq(sc, `/${planId}`, {
    method: 'PATCH',
    body: {
      expectedVersion: latestVer,
      shots: [
        { index: 1, replacement, camera: 'push', amount: 90, transition: 'dissolve', transitionFrames: 8 },
      ],
    },
  })
  assert.equal(patched.status, 200, patched.text)
  const vNext = patched.body as Parameters<typeof assertReplacementState>[0] & {
    plan: { latestVersion: number }
  }
  assertReplacementState(vNext, input.lockedVersionId, repPng.version.versionId)
  return vNext.plan.latestVersion
}

function assertExportZipValid(zipBytes: Buffer, expectedSha: string) {
  assert.equal(createHash('sha256').update(zipBytes).digest('hex'), expectedSha)
  const inspected = inspectZip(zipBytes)
  for (const name of [
    'manifest.json',
    'movie.mp4',
    'p1.png',
    'p2.png',
    'p3.png',
    'project/remake-map.json',
    'project/remake-review.json',
  ]) {
    assert.ok(inspected.names.includes(name))
  }
  assert.ok(inspected.names.some((name) => name.startsWith('project/assets/replacement-1.')))
  assertNoPlanLeaks(inspected.manifest, 'manifest.json')
  assertNoPlanLeaks(inspected.review, 'remake-review.json')
  assertNoPlanLeaks(inspected.remakeMap, 'remake-map.json')
  assert.deepEqual(inspected.review.unreplacedShots, [1, 3])
  assert.deepEqual(inspected.review.replacedShots, [2])
  assert.equal(inspected.review.outputFrames, 90)
  assert.ok(typeof inspected.review.audioMatch === 'number' && inspected.review.audioMatch > 0.8)
}

async function verifyPreviewAndImmutableExports(input: {
  h: RemakePlanHarness
  sc: RemakeScenario
  planId: string
  v1Run: { runId: string; outputSha256: string }
  v2Version: number
}) {
  const { h, sc, planId, v1Run, v2Version } = input
  const prev = await h.planReq(sc, `/${planId}/previews`, {
    method: 'POST',
    body: { requestKey: 'prev-v2', engine: 'self', version: v2Version },
  })
  assert.equal(prev.status, 201, prev.text)
  const prevRun = (prev.body as { run: { status: string; contentType: string; playback: { url: string } } })
    .run
  assert.equal(prevRun.status, 'succeeded')
  assert.equal(prevRun.contentType, 'image/jpeg')
  const prevBytes = await h.fetchGrant(prevRun.playback.url)
  assert.equal(prevBytes[0], 0xff)
  assert.equal(prevBytes[1], 0xd8)
  const exp2 = await h.planReq(sc, `/${planId}/exports`, {
    method: 'POST',
    body: { requestKey: 'exp-v2', engine: 'self', version: v2Version },
  })
  assert.equal(exp2.status, 201, exp2.text)
  const run2 = (exp2.body as { run: { runId: string; status: string; outputSha256: string } }).run
  assert.equal(run2.status, 'succeeded')
  assert.notEqual(run2.outputSha256, v1Run.outputSha256)
  const grant2 = await h.planReq(sc, `/${planId}/runs/${run2.runId}/download-grants`, {
    method: 'POST',
    body: {},
  })
  assertExportZipValid(
    await h.fetchGrant((grant2.body as { grant: { url: string } }).grant.url),
    run2.outputSha256,
  )
  const grant1 = await h.planReq(sc, `/${planId}/runs/${v1Run.runId}/download-grants`, {
    method: 'POST',
    body: {},
  })
  assert.equal(
    createHash('sha256')
      .update(await h.fetchGrant((grant1.body as { grant: { url: string } }).grant.url))
      .digest('hex'),
    v1Run.outputSha256,
  )
}

export async function runCoreClosureFlow(input: {
  h: RemakePlanHarness
  sc: RemakeScenario
  assetId: string
  reference: { id: string; sourceVersionId: string }
  multiShotBytes: Buffer
  replacementPngBytes: Buffer
}) {
  const planId = await createAndReconcilePlan(input.h, input.sc, input.reference.id)
  const exp1 = await input.h.planReq(input.sc, `/${planId}/exports`, {
    method: 'POST',
    body: { requestKey: 'exp-v1', engine: 'self', version: 1 },
  })
  assert.equal(exp1.status, 201, exp1.text)
  const v1Run = (exp1.body as { run: { runId: string; status: string; outputSha256: string } }).run
  assert.equal(v1Run.status, 'succeeded')
  const v2Version = await reviewSwitchAndReplace({
    h: input.h,
    sc: input.sc,
    planId,
    assetId: input.assetId,
    lockedVersionId: input.reference.sourceVersionId,
    multiShotBytes: input.multiShotBytes,
    replacementPngBytes: input.replacementPngBytes,
  })
  await verifyPreviewAndImmutableExports({ h: input.h, sc: input.sc, planId, v1Run, v2Version })
}
