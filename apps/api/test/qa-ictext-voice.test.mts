import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { startRemakePlanHarness, syntheticMultiShotBytes } from './support/remake-plan-http-harness.mts'

// portable desktop/popost/analyze.py:355–371。只比较人声区间与请求，不推断识别文字。
test('IC-015 原人声阈值与默认委托分别出站，固定毫秒回执重开不重发', async (t) => {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario('voice-intervals', 'ic')
  h.seedSpeechProfiles(sc.group.namespace)
  const sim = h.modelSimulator
  sim.setAnalysisScenario({ submitStatus: 'succeeded' })
  const bytes = syntheticMultiShotBytes()
  const video = await h.uploadMedia(sc, {
    fileName: 'voice.mp4',
    contentType: 'video/mp4',
    bytes,
    category: 'video',
    purpose: 'reference',
  })
  const versionId = video.version.versionId
  const ref = await h.refReq(sc, '', { method: 'POST', body: { assetId: video.asset.id, versionId } })
  assert.equal(ref.status, 201)
  const referenceId = (ref.body as { reference: { id: string } }).reference.id
  const posts = () => sim.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/analyses')
  for (const requestKey of ['explicit', 'default']) {
    const start = posts().length
    const body = {
      referenceId,
      requestKey,
      name: requestKey,
      cuts: [10, 40],
      speechProfileKey: 'speech-analysis-default',
      ...(requestKey === 'explicit'
        ? { speechOptions: { voice: { minVoiceMs: 160, minSilenceMs: 250, padMs: 60 } } }
        : {}),
    }
    const send = () => h.planReq(sc, '', { method: 'POST', body })
    const created = await send()
    assert.equal(created.status, 201)
    const { plan } = created.body as {
      plan: {
        planId: string
        analysis: { sound: { speech: { status: string; voice: unknown; silence: unknown } } }
      }
    }
    assertIntervals(plan.analysis.sound.speech)
    const opened = await h.planReq(sc, '/' + plan.planId, { method: 'GET' })
    assert.equal(opened.status, 200)
    assert.deepEqual((opened.body as { plan: unknown }).plan, plan)
    assert.equal((await send()).status, 200)
    assert.equal(posts().length, start + 1)
    assertAnalysis(posts()[start]!.body, requestKey, versionId, bytes)
  }
})

function assertIntervals(speech: { status: string; voice: unknown; silence: unknown }) {
  assert.equal(speech.status, 'succeeded')
  assert.deepEqual(speech.voice, {
    source: 'model',
    intervals: [
      { beginMs: 0, endMs: 1560 },
      { beginMs: 3940, endMs: 5500 },
    ],
    totalMs: 3120,
  })
  assert.deepEqual(speech.silence, {
    noiseDb: -40,
    minDurationMs: 1500,
    intervals: [{ beginMs: 1500, endMs: 4000 }],
    totalMs: 2500,
  })
}
function assertAnalysis(raw: unknown, requestKey: string, versionId: string, bytes: Uint8Array) {
  const sent = raw as {
    analysis?: unknown
    model: unknown
    normalization: unknown
    source: { readGrant: { objectVersion: string; sha256: string; byteSize: number } }
  }
  assert.deepEqual(sent.model, {
    purpose: 'speech.analysis',
    profileKey: 'speech-analysis-default',
    parameters: {},
  })
  assert.deepEqual(sent.normalization, { sampleRate: 16000, channels: 1 })
  assert.deepEqual(
    sent.analysis,
    requestKey === 'explicit' ? { voice: { minVoiceMs: 160, minSilenceMs: 250, padMs: 60 } } : undefined,
  )
  const grant = sent.source.readGrant
  assert.equal(grant.objectVersion, versionId)
  assert.equal(grant.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(grant.byteSize, bytes.length)
}
