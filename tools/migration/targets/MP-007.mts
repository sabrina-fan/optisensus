import { runAdapter } from '../adapter.mts'

import type { ProbedMedia } from '../../../apps/api/src/render/media.ts'
const { prepareRecipe, expectedOutput } = await import('../../../apps/api/src/render/engine-support.ts')
const { defaultRenderApprovals } = await import('../../../apps/api/src/render/license.ts')
const { verifyOutputProbe } = await import('../../../apps/api/src/render/media.ts')
const { RenderError } = await import('../../../apps/api/src/render/errors.ts')

await runAdapter((input: { recipe: unknown; probe?: ProbedMedia }) => {
  try {
    const prepared = prepareRecipe(input.recipe, defaultRenderApprovals())
    if (input.probe) return verifyOutputProbe(input.probe, prepared.recipe)
    return {
      executable: prepared.license.runtime.executable,
      durationSeconds: expectedOutput(prepared.recipe).durationSeconds,
      exports: prepared.fragment?.exports ?? [],
    }
  } catch (error) {
    if (
      error instanceof RenderError &&
      [
        'RENDER_AST_REJECTED',
        'RENDER_LICENSE_BLOCKED',
        'RENDER_FONT_FORBIDDEN',
        'RENDER_FRAME_MISMATCH',
        'RENDER_AUDIO_INVALID',
      ].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
