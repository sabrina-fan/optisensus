import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { connectRemakePlanStore } from '../src/remake-plan-store.ts'
import { runCoreClosureFlow } from './support/remake-plan-core-flow.mts'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  syntheticReplacementPngBytes,
  type RemakePlanHarness,
} from './support/remake-plan-http-harness.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'

let h: RemakePlanHarness
let multiShotBytes: Buffer
let replacementPngBytes: Buffer

before(async () => {
  multiShotBytes = syntheticMultiShotBytes()
  replacementPngBytes = syntheticReplacementPngBytes()
  h = await startRemakePlanHarness()
})

after(async () => {
  await h?.close()
})

async function importRef(label: string) {
  const sc = await h.scenario(label, 'ic')
  const video = await h.uploadMedia(sc, {
    fileName: 'ref-multi.mp4',
    contentType: 'video/mp4',
    bytes: multiShotBytes,
    category: 'video',
    purpose: 'reference',
  })
  const refRes = await h.refReq(sc, '', {
    method: 'POST',
    body: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  assert.equal(refRes.status, 201, refRes.text)
  return {
    sc,
    video,
    reference: (refRes.body as { reference: { id: string; sourceVersionId: string; sha256: string } })
      .reference,
  }
}

test('完整闭环：分析分镜与语音、替换单镜后未替换镜仍引用原版本、逐镜复核失效、预览与不可变导出包', async () => {
  const { sc, video, reference } = await importRef('core')
  await runCoreClosureFlow({ h, sc, assetId: video.asset.id, reference, multiShotBytes, replacementPngBytes })
})

test('分析取消与迟到结果不覆盖、语音无有效人声审计及 requireDepth 阻断', async () => {
  const { sc, reference } = await importRef('analysis-guards')
  h.seedSpeechProfiles(sc.group.namespace)
  h.modelSimulator.setAnalysisOutcome('review')
  const created = await h.planReq(sc, '', {
    method: 'POST',
    body: {
      requestKey: 'plan-guard-1',
      referenceId: reference.id,
      name: '分析护栏测试',
      speechProfileKey: 'speech-analysis-review',
    },
  })
  assert.equal(created.status, 201, created.text)
  const plan1 = (created.body as { plan: { planId: string; analysisGeneration: number } }).plan
  const cancelled = await h.planReq(sc, `/${plan1.planId}/analysis/cancel`, { method: 'POST', body: {} })
  const afterCancel = (
    cancelled.body as {
      plan: { analysisStatus: string; analysisGeneration: number; activeAnalysisId: string | null }
    }
  ).plan
  assert.equal(afterCancel.analysisStatus, 'cancelled')
  assert.ok(afterCancel.analysisGeneration > plan1.analysisGeneration)
  assert.equal(afterCancel.activeAnalysisId, null)
  const reconCancelled = await h.planReq(sc, `/${plan1.planId}/analysis/reconcile`, {
    method: 'POST',
    body: {},
  })
  assert.equal((reconCancelled.body as { plan: { analysisStatus: string } }).plan.analysisStatus, 'cancelled')
  const reanalyzed = await h.planReq(sc, `/${plan1.planId}/analyze`, {
    method: 'POST',
    body: { speechProfileKey: 'speech-analysis-review' },
  })
  assert.equal((reanalyzed.body as { plan: { analysisStatus: string } }).plan.analysisStatus, 'analyzing')
  const reconReview = await h.planReq(sc, `/${plan1.planId}/analysis/reconcile`, { method: 'POST', body: {} })
  const reviewedPlan = (
    reconReview.body as {
      plan: {
        analysisStatus: string
        analysis: {
          sound: { voiceAudit: { noValidVoice: boolean; speechRate: number | null; reviewRequired: boolean } }
        }
      }
    }
  ).plan
  assert.equal(reviewedPlan.analysisStatus, 'flagged')
  assert.equal(reviewedPlan.analysis.sound.voiceAudit.noValidVoice, true)
  assert.equal(reviewedPlan.analysis.sound.voiceAudit.speechRate, null)
  assert.equal(reviewedPlan.analysis.sound.voiceAudit.reviewRequired, true)
  const needDepth = await h.planReq(sc, '', {
    method: 'POST',
    body: { requestKey: 'plan-depth-req', referenceId: reference.id, name: '需要深度', requireDepth: true },
  })
  assert.equal(needDepth.status, 422, needDepth.text)
  assert.equal((needDepth.body as { code: string }).code, 'REMAKE_DEPTH_REQUIRED')
})

test('可选 MP-005-L OCR 与异常输出阻断不编造字幕', async () => {
  const { sc, reference } = await importRef('ocr')
  h.seedOcrProfiles(sc.group.namespace)
  const okOcr = await h.planReq(sc, '', {
    method: 'POST',
    body: {
      requestKey: 'plan-ocr-ok',
      referenceId: reference.id,
      name: 'OCR正常',
      ocrProfileKey: 'ocr-default',
    },
  })
  assert.equal(okOcr.status, 201, okOcr.text)
  const shotsOk = (okOcr.body as { version: { snapshot: { shots: { ocrText: { text: string }[] }[] } } })
    .version.snapshot.shots
  assert.ok(shotsOk.some((s) => s.ocrText.length > 0))
  const badOcr = await h.planReq(sc, '', {
    method: 'POST',
    body: {
      requestKey: 'plan-ocr-bad',
      referenceId: reference.id,
      name: 'OCR异常',
      ocrProfileKey: 'ocr-missing',
    },
  })
  assert.equal(badOcr.status, 201, badOcr.text)
  const shotsBad = (
    badOcr.body as {
      version: { snapshot: { shots: { ocrText: { text: string }[]; ocrBlocked: string | null }[] } }
    }
  ).version.snapshot.shots
  assert.ok(shotsBad.every((s) => s.ocrText.length === 0 && s.ocrBlocked !== null))
})

async function markRunningForRestart(
  sc: Awaited<ReturnType<typeof importRef>>['sc'],
  runId: string,
): Promise<void> {
  const store = await connectRemakePlanStore(h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  try {
    const scope = {
      workspaceId: sc.group.workspaceId,
      ownerNamespace: sc.group.namespace,
      workbench: 'ic' as const,
      projectId: sc.project.id,
    }
    assert.ok(
      await store.transitionRunStatus(scope, runId, ['cancelled'], {
        status: 'running',
        cancelRequested: false,
        completedAt: null,
        errorCode: null,
        errorMessage: null,
      }),
    )
  } finally {
    await store.disconnect()
  }
}

test('异步取消、服务重启中断恢复与渲染引擎放行门控', async () => {
  const { sc, reference } = await importRef('runs')
  const created = await h.planReq(sc, '', {
    method: 'POST',
    body: { requestKey: 'plan-runs-1', referenceId: reference.id, name: '运行状态测试' },
  })
  const planId = (created.body as { plan: { planId: string } }).plan.planId
  const blocked = await h.planReq(sc, `/${planId}/exports`, {
    method: 'POST',
    body: { requestKey: 'exp-blocked', engine: 'internal-popost' },
  })
  assert.equal(blocked.status, 403, blocked.text)
  assert.equal((blocked.body as { code: string }).code, 'POPOST_LICENSE_BLOCKED')
  const asyncRes = await h.planReq(sc, `/${planId}/exports`, {
    method: 'POST',
    body: { requestKey: 'exp-async-cancel', engine: 'self', async: true },
  })
  assert.equal(asyncRes.status, 202, asyncRes.text)
  const asyncRunId = (asyncRes.body as { run: { runId: string } }).run.runId
  assert.equal(
    (await h.planReq(sc, `/${planId}/runs/${asyncRunId}/cancel`, { method: 'POST', body: {} })).status,
    200,
  )
  await new Promise((r) => setTimeout(r, 400))
  const afterWait = (await h.planReq(sc, `/${planId}/runs/${asyncRunId}`)).body as {
    run: { status: string; outputVersionId: string | null }
  }
  assert.equal(afterWait.run.status, 'cancelled')
  assert.equal(afterWait.run.outputVersionId, null)
  await markRunningForRestart(sc, asyncRunId)
  await h.restart()
  const interrupted = (await h.planReq(sc, `/${planId}/runs/${asyncRunId}`)).body as {
    run: { status: string; errorCode: string }
  }
  assert.equal(interrupted.run.status, 'interrupted')
  assert.equal(interrupted.run.errorCode, 'REMAKE_PLAN_INTERRUPTED')
  const recovered = (
    await h.planReq(sc, `/${planId}/runs/${asyncRunId}/recover`, { method: 'POST', body: {} })
  ).body as { run: { status: string; attempt: number; outputSha256: string } }
  assert.equal(recovered.run.status, 'succeeded')
  assert.equal(recovered.run.attempt, 2)
  assert.equal(recovered.run.outputSha256.length, 64)
})

test('权限与工作台隔离：只读 403、跨项目 404、非 IC 工作台 403、禁止宿主字段 400', async () => {
  const { sc, reference } = await importRef('perms')
  const planId = (
    (
      await h.planReq(sc, '', {
        method: 'POST',
        body: { requestKey: 'plan-perm-1', referenceId: reference.id, name: '权限计划' },
      })
    ).body as { plan: { planId: string } }
  ).plan.planId
  const viewer = await createActiveAccount(h.context(), 'rmp-viewer@example.test', '复刻计划只读成员')
  await acceptInvitation(
    h.context(),
    viewer.cookie,
    await inviteMember(h.context(), sc.group.account.cookie, sc.group.workspaceId, viewer.email, 'viewer'),
  )
  assert.equal((await h.planReq(sc, `/${planId}`, { cookie: viewer.cookie })).status, 200)
  assert.equal(
    (
      await h.planReq(sc, `/${planId}/shots/0/review`, {
        method: 'POST',
        cookie: viewer.cookie,
        body: { status: 'approved' },
      })
    ).status,
    403,
  )
  assert.equal(
    (
      await h.planReq(sc, '', {
        method: 'POST',
        body: { requestKey: 'bad-path', referenceId: reference.id, name: 'x', localPath: '/tmp/a' },
      })
    ).status,
    400,
  )
  assert.equal((await h.planReq(await h.scenario('cy-only', 'cy'), '', { workbench: 'cy' })).status, 403)
  const other = await h.scenario('other', 'ic')
  assert.equal((await h.planReq(sc, `/${planId}`, { cookie: other.group.account.cookie })).status, 403)
  assert.equal((await h.planReq(other, `/${planId}`)).status, 404)
})
