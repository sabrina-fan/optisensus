import { windows, shotEvidence, shortShot } from './video-analysis-shots.js'
import { previousWords, windowWords } from './video-analysis-transcript.js'
import type { Inspection } from '../hypit-remake/inspect.js'
import { frameSamplingRuntime } from '../canvas-frame-job.js'

import { validateFrameSampleJobRequestV31 } from '../mp-003-contract.js'
import { digest } from './turn-key.js'
import { diagnosticOf } from '../hypit/errors.js'
import { Waiting } from '../hypit-remake/gateway.js'
import { createSampler, probeVideoSize, type AnalyzeRange } from '../hypit-remake/inspect.js'
import { videoQuestion, visionSelection } from './video-analysis-input.js'
import { visionGateway } from './video-analysis-gateway.js'
import type { MediaRequest, Source, Outcome } from './media-action.js'
import { AssistantError } from './errors.js'
import { AccessError } from '../access-policy.js'

type Observation = Awaited<ReturnType<ReturnType<typeof visionGateway>['ask']>>['observation']

type Context = {
  req: MediaRequest
  source: Source
  question: ReturnType<typeof videoQuestion>
  selection: ReturnType<typeof visionSelection>
  gateway: ReturnType<typeof visionGateway>
}
type Metadata = Awaited<ReturnType<typeof probeVideoSize>>
type SampleReceipt = Pick<import('../mp-003-contract.js').ExecutionV31, 'executionId' | 'usageId' | 'status'>
export function videoInspection(
  identity: import('../identity.service.js').IdentityService,
  scope: import('./types.js').AssistantScope,
  gateway: MediaRequest['services']['gateway'],
) {
  return (source: Source) => {
    const { media, caller, mediaContext } = frameSamplingRuntime({ identity, scope })
    return { source, media, context: mediaContext, caller, assets: gateway.forAssets() }
  }
}
export async function prepareAnalysis(req: MediaRequest, source: Source) {
  const question = videoQuestion(req.args)
  const selection = visionSelection(req.options)
  const gateway = visionGateway(req, source, selection)
  // Reject stale selections before reserving the decision key. The user can still decline.
  await gateway.check()
  return async (): Promise<Outcome> => {
    await gateway.check()
    const input = req.services.inspection(source)
    const metadata = await probeVideoSize(input).catch((error: unknown) => {
      if (error instanceof AccessError) throw error
      if (diagnosticOf(error).code !== 'MEDIA_INVALID') throw error
      return null
    })
    if (!metadata)
      return {
        status: 'failed',
        code: 'video_probe_failed',
        question: question.question,
        nodeId: question.nodeId,
        detailed: question.detailed,
        requestedRange: question,
        ...selection.expectedModel,
        profileKey: selection.profileKey,
      }

    return analyze({ req, source, question, selection, gateway }, input, metadata)
  }
}

// 在申请写授权前区分新窗口与已尝试的原单。过往版本没有逐窗记录，只允许查询。
function sampleOrders(req: MediaRequest, media: Inspection['media'], legacy: boolean): Inspection['media'] {
  return {
    probeMediaV3: media.probeMediaV3.bind(media),
    getExecutionV31: media.getExecutionV31.bind(media),
    submitJobFrameSample: media.submitJobFrameSample.bind(media),
    async lookupJobFrameSample(request) {
      const result = await media.lookupJobFrameSample(request)
      if (result.kind !== 'authoritative-not-accepted' || !result.mayAutoResubmit) return result
      if (legacy) throw new Waiting('旧采样单待核对')
      const mode = await req.store.beginTurn({
        scope: req.scope,
        canvasId: req.canvas.id,
        id: 'aud_' + digest([req.key, 'video-sample', request.idempotencyKey]),
        fingerprint: digest(request.idempotencyKey),
        version: req.expectedVersion,
      })
      if (mode !== 'initial') throw new Waiting('原采样单待核对')
      return result
    },
  }
}

async function sampling(ctx: Context, input: Inspection, meta: Metadata, samples: SampleReceipt[]) {
  const { req, question, selection, source, gateway } = ctx
  const { probe, readGrant, durationMs } = meta
  const { detailed } = question
  const mode = await req.store.beginTurn({
    // 旧请求未保存策略指纹，beginTurn 返回 lookup-only，沿用原采样与视觉键。
    instruction: 'video-shots-v1',
    scope: req.scope,
    canvasId: req.canvas.id,
    id: 'aud_' + digest([req.key, 'video-source']),
    fingerprint: digest([
      source,
      probe.firstPts,
      probe.durationPts,
      probe.timeBaseNumerator,
      probe.timeBaseDenominator,
      question,
      selection,
    ]),
    version: req.expectedVersion,
  })
  const reuse = { projectId: req.scope.projectId, run: req.key, samples: new Map() }
  const legacy = mode === 'lookup-only'
  const sampler = createSampler(
    {
      ...input,
      media: sampleOrders(req, input.media, legacy),
      onSampleReceipt: (item) => samples.push(item),
      beforeSampleSubmit: async (request) => {
        await gateway.check()
        const { writeGrant, readGrants } = request.transfer
        if (
          validateFrameSampleJobRequestV31(request).length ||
          [writeGrant, readGrants[0]].some((g) => !(Date.parse(g.expiresAt) > Date.now()))
        )
          throw Error('采样授权失效')
      },
      reuse,
      probe,
      readGrant,
    },
    detailed ? 'detailed' : 'normal',
    durationMs,
    8,
  )
  return { ...sampler, legacy, words: legacy ? [] : await previousWords(req, source) }
}
async function analyze(ctx: Context, input: Inspection, metadata: Metadata): Promise<Outcome> {
  const { question, selection, source, gateway } = ctx
  const { durationMs } = metadata
  const { nodeId, startMs, detailed } = question
  const endMs = Math.min(question.endMs ?? durationMs, durationMs)
  const step = detailed ? 500 : 1000
  const observed: Observation[] = []
  const repeats: { timestampMs: number; sameAsMs: number }[] = []
  const samples: SampleReceipt[] = []
  const evidence = {
    nodeId,
    samples,
    reviewEnabled: selection.review,
    question: question.question,
    sourceVersion: source.versionId,
    requestedRange: { startMs, endMs },
    detailed,
    profileKey: selection.profileKey,
    ...selection.expectedModel,
    observed,
    repeats,
  }
  if (startMs >= endMs) return { ...evidence, status: 'failed', code: 'VIDEO_RANGE_REQUIRED' }

  const sampler = await sampling(ctx, input, metadata, samples)
  const plan = windows(startMs, endMs, step)
  const { batch, receipt, review } = collector(ctx, sampler, { ...evidence, sparse: plan.sparse })
  try {
    for (const range of plan.ranges) {
      await batch(range, question.endMs !== undefined && endMs - startMs <= 250)
    }
    const followup = review()
    if (followup) await batch(followup, true)
  } catch (error) {
    const outcome = failure(error, receipt())
    await gateway.check()
    return outcome
  }
  await gateway.check()
  return observed.length
    ? { ...receipt(), status: 'succeeded' }
    : { ...receipt(), status: 'failed', code: 'NO_VIDEO_FRAMES' }
}
type Evidence = {
  sparse: boolean
  observed: Observation[]
  repeats: { timestampMs: number; sameAsMs: number }[]
}
function collector(
  { gateway, question, selection }: Context,
  sampler: Awaited<ReturnType<typeof sampling>>,
  evidence: Evidence,
) {
  const { observed, repeats } = evidence
  let review: AnalyzeRange | undefined
  let windowsWithoutFrames = 0
  let missed: AnalyzeRange | undefined
  const cutTimesMs: number[] = []
  function recordCuts(range: AnalyzeRange, shots: ReturnType<typeof shotEvidence>) {
    cutTimesMs.push(...shots.slice(1).map((shot) => shot.startMs))
    if (selection.review) missed ??= shortShot(range, shots)
  }
  async function batch(range: AnalyzeRange, original: boolean) {
    await gateway.check()
    const detect = !original && !sampler.legacy && range.endMs - range.startMs >= 300
    const sample = await sampler.sample([range], original, detect)
    const shots = shotEvidence(range, sampler.cuts, sample.frames)
    if (detect) recordCuts(range, shots)
    repeats.push(...sample.repeats)
    if (!sample.frames.length) {
      if (!sample.repeats.length) windowsWithoutFrames++
      return
    }
    const response = await gateway.ask({
      ...range,
      question: question.question,
      frames: sample.frames,
      legacy: sampler.legacy,
      shots,
      quotes: windowWords(sampler.words, range),
      canReview: selection.review && !original && !review,
    })
    observed.push(response.observation)
    review ??= response.review
  }
  function receipt() {
    observed.sort((a, b) => a.startMs - b.startMs)
    const sentFrames = observed.reduce((count, item) => count + item.evidence.length, 0)
    return {
      ...evidence,
      windowsWithoutFrames,
      cutTimesMs,
      sentFrames,
      sampledFrames: sentFrames + repeats.length,
      repeatedFrames: repeats.length,
    }
  }

  return { batch, receipt, review: () => review ?? missed }
}

function failure(error: unknown, receipt: Evidence): Outcome {
  if (
    error instanceof AssistantError ||
    (error instanceof AccessError &&
      ([401, 403].includes(error.status) || error.code === 'CANVAS_FRAME_SOURCE_INVALID'))
  )
    throw error
  if (
    (error instanceof AccessError &&
      ['PLATFORM_UNAVAILABLE', 'PLATFORM_RESPONSE_INVALID'].includes(error.code)) ||
    error instanceof Waiting ||
    diagnosticOf(error).code === 'MEDIA_TIMEOUT'
  )
    return { ...receipt, status: 'pending' }
  return {
    ...receipt,
    status: 'failed',
    code: receipt.observed.length ? 'video_analysis_partial' : 'video_analysis_failed',
  }
}
