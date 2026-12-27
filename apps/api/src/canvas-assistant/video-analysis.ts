import { frameSamplingRuntime } from '../canvas-frame-job.js'
import type { Inspection } from '../hypit-remake/inspect.js'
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
  return (source: Source): Inspection => {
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

async function sampling(ctx: Context, input: Inspection, meta: Metadata, samples: SampleReceipt[]) {
  const { req, question, selection, source, gateway } = ctx
  const { probe, readGrant, durationMs } = meta
  const { detailed } = question
  await req.store.beginTurn({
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
  return createSampler(
    {
      ...input,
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
  if (startMs >= endMs || endMs - startMs > step * 32)
    return { ...evidence, status: 'failed', code: 'VIDEO_RANGE_REQUIRED' }

  const sampler = await sampling(ctx, input, metadata, samples)
  const { batch, receipt, review } = collector(ctx, sampler, evidence)
  try {
    for (let from = startMs; from < endMs; from += step * 8) {
      await batch(
        { startMs: from, endMs: Math.min(endMs, from + step * 8) },
        question.endMs !== undefined && endMs - startMs <= 250,
      )
    }
    const followup = review()
    if (followup) await batch(followup, true)
  } catch (error) {
    return failure(error, receipt())
  }
  await gateway.check()
  return observed.length
    ? { ...receipt(), status: 'succeeded' }
    : { ...receipt(), status: 'failed', code: 'NO_VIDEO_FRAMES' }
}
type Evidence = { observed: Observation[]; repeats: { timestampMs: number; sameAsMs: number }[] }
function collector(
  { gateway, question, selection }: Context,
  sampler: ReturnType<typeof createSampler>,
  evidence: Evidence,
) {
  const { observed, repeats } = evidence
  let review: AnalyzeRange | undefined
  let windowsWithoutFrames = 0
  async function batch(range: AnalyzeRange, original: boolean) {
    await gateway.check()
    const sample = await sampler.sample([range], original)
    repeats.push(...sample.repeats)
    if (!sample.frames.length) {
      if (!sample.repeats.length) windowsWithoutFrames++
      return
    }
    const response = await gateway.ask({
      ...range,
      question: question.question,
      frames: sample.frames,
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
      sentFrames,
      sampledFrames: sentFrames + repeats.length,
      repeatedFrames: repeats.length,
    }
  }

  return { batch, receipt, review: () => review }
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
