import { segmentGenerationProfile, sha256Hex } from './budget-estimate.js'
import { buildPlan } from './generation-plan.js'
import { pushErrorBlocker } from './generation-remake-blockers.js'
import type { RemakeBlockerView, RemakePlanView } from './generation-remake-types.js'
import { mediaReady } from './model.ops.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import type { JmSegment, JmTaskRecord } from './types.js'

export type RemakePlanInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segment: JmSegment
  position: number
  segmentIndex: number
  versions: readonly JmSegmentVersionRecord[]
  blockers: RemakeBlockerView[]
}

export type RemakePlanResolution = {
  plan: RemakePlanView | null
  planDigest: string | null
}

type ReadyMedia = ReturnType<typeof mediaReady>

async function readyMediaOf(input: RemakePlanInput): Promise<ReadyMedia | null> {
  const media = await input.deps.store.taskMediaFor(input.task.id, input.context.scope)
  try {
    return mediaReady(input.task, media)
  } catch (error) {
    pushErrorBlocker(input.blockers, error)
    return null
  }
}

async function builtPlanOf(
  input: RemakePlanInput,
  readyMedia: ReadyMedia,
): Promise<RemakePlanResolution | null> {
  try {
    const built = await buildPlan({
      deps: input.deps,
      context: input.context,
      task: input.task,
      segment: input.segment,
      position: input.position,
      segmentIndex: input.segmentIndex,
      versions: input.versions,
      media: readyMedia,
    })
    const profile = segmentGenerationProfile(input.task.kind, input.segmentIndex, input.task.modelParameters)
    const plan: RemakePlanView = {
      resolution: built.resolution,
      aspectRatio: built.aspectRatio,
      durationSec: built.durationSec,
      mode: profile.mode,
      prompt: built.prompt,
    }
    const planDigest = sha256Hex({
      prompt: built.prompt,
      references: built.references,
      continuity: built.continuity,
      durationSec: built.durationSec,
      resolution: built.resolution,
      aspectRatio: built.aspectRatio,
    })
    return { plan, planDigest }
  } catch (error) {
    pushErrorBlocker(input.blockers, error)
    return null
  }
}

export async function resolveRemakePlan(input: RemakePlanInput): Promise<RemakePlanResolution> {
  const readyMedia = await readyMediaOf(input)
  if (readyMedia === null) return { plan: null, planDigest: null }
  const built = await builtPlanOf(input, readyMedia)
  if (built === null) return { plan: null, planDigest: null }
  return built
}
