import { runAdapter } from '../adapter.mts'
import { AnimationError } from '../../../apps/api/src/animation/errors.ts'
import {
  buildAnimationSnapshot,
  renderPlanForSnapshot,
  snapshotDigestOf,
} from '../../../apps/api/src/animation/snapshot.ts'

type Input = Parameters<typeof buildAnimationSnapshot>[0] & {
  snapshot: Record<string, unknown>
  nextTitle?: string
  expectedDigest?: string
}

await runAdapter((input: Input) => {
  try {
    const snapshot = buildAnimationSnapshot(input)
    const digest = input.expectedDigest ?? snapshotDigestOf(snapshot)
    if (input.nextTitle !== undefined) input.snapshot.title = input.nextTitle
    const { recipe, payload } = renderPlanForSnapshot(snapshot, digest)
    return {
      title: recipe.title,
      version: payload.template.version,
      engine: recipe.engine,
      template: recipe.template,
      output: recipe.output,
      durationSeconds: payload.timeline.durationSeconds,
      assetVersion: payload.input.asset.versionId,
      image: recipe.input,
    }
  } catch (error) {
    if (
      error instanceof AnimationError &&
      [
        'ANIMATION_SNAPSHOT_INVALID',
        'ANIMATION_RECIPE_FORBIDDEN',
        'ANIMATION_TEMPLATE_INVALID',
        'ANIMATION_ASSET_UNSUPPORTED',
        'ANIMATION_TIMELINE_INVALID',
      ].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
