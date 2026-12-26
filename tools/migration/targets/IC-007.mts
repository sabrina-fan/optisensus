import { runAdapter } from '../adapter.mts'
import {
  validateImageCreation,
  buildImageGenerationBody,
} from '../../../apps/web/lib/image-creation-model.ts'
import type { ImageCreationDraft, ImageCreationAsset } from '../../../apps/web/lib/image-creation-types.ts'
import type { ModelCapability } from '../../../apps/web/lib/model-settings-types.ts'
type Input = {
  draft: ImageCreationDraft
  assets: ImageCreationAsset[]
  profile: ModelCapability
  key: string
}
await runAdapter(({ draft, profile, assets, key }: Input) => {
  const result = validateImageCreation(draft, [profile], assets)
  return result.ok ? buildImageGenerationBody(result.request, key) : { error: result.error.code }
})
