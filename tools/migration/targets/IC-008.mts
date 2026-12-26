import { runAdapter } from '../adapter.mts'
import type { ModelCapabilityView } from '../../../apps/api/src/mp-005-views.ts'
import type { ModelGenerationSubmission } from '../../../apps/api/src/mp-005-contract.ts'
import type { VideoGenerationRequestBody } from '../../../apps/web/lib/video-generation-types.ts'
import {
  createSubmittingTask,
  applyVideoSubmitFailure,
  serializeVideoTasks,
  parseVideoTasks,
  recoverableVideoTasks,
  type VideoFailureInfo,
} from '../../../apps/web/lib/video-generation-tasks.ts'
const { preflightGeneration } = await import('../../../apps/api/src/mp-005-generation-preflight.ts')
type Input =
  | { profile: ModelCapabilityView; submission: ModelGenerationSubmission; mediaTypes: string[] }
  | { request: VideoGenerationRequestBody; now: string; failure: VideoFailureInfo }
await runAdapter((input: Input) => {
  if ('submission' in input) {
    const result = preflightGeneration(input.profile, input.submission, input.mediaTypes)
    return result.ok ? result.plan : { status: result.failure.status, code: result.failure.code }
  }
  const { request, now, failure } = input
  const task = createSubmittingTask({ request, now, profileDisplayName: request.profileKey })
  const failed = applyVideoSubmitFailure(task, failure, now)
  const restored = parseVideoTasks(serializeVideoTasks([failed]))
  return {
    states: restored.map((task) => task.status),
    recoverable: recoverableVideoTasks(restored).map((task) => task.request.idempotencyKey),
  }
})
