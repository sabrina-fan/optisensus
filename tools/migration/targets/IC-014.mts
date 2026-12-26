import { runAdapter } from '../adapter.mts'
import { PopostError } from '../../../apps/api/src/popost/errors.ts'
import { requirePopostEngine } from '../../../apps/api/src/popost/license.ts'
import { extendedSeconds, framesFor, voiceSourceOf } from '../../../apps/api/src/popost/narration.ts'
import { parseRenderBody } from '../../../apps/api/src/popost/policy.ts'

type Engine = Parameters<typeof requirePopostEngine>[0]
type Input =
  | { request: { requestKey: string; engine?: Engine }; approval?: Record<string, unknown> }
  | { engine: Engine }
  | { enabled: boolean; scenes: { audioVersionId: string | null; seconds: number; spoken: number }[] }

await runAdapter((input: Input) => {
  try {
    if (!('scenes' in input)) {
      const request = 'request' in input ? input.request : { requestKey: 'qa', engine: input.engine }
      const approval = 'approval' in input ? JSON.stringify(input.approval) : undefined
      const { engine, runtime, license } = requirePopostEngine(parseRenderBody(request).engine, {
        OPTISENSUS_POPOST_APPROVAL: approval,
      })
      return {
        ...('request' in input ? { engine } : {}),
        available: runtime.available,
        internalOnly: license.internalOnly,
      }
    }
    return input.scenes.map((scene, index) => ({
      source: voiceSourceOf(scene, input.enabled),
      frames: framesFor(extendedSeconds(scene.seconds, scene.spoken, index)),
    }))
  } catch (error) {
    if (
      error instanceof PopostError &&
      (error.code === 'POPOST_LICENSE_BLOCKED' || error.code === 'POPOST_NARRATION_TOO_LONG')
    )
      return { error: error.code }
    throw error
  }
})
