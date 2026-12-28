import {
  collectVideoGeneration,
  confirmVideoGeneration,
  recoverVideoGeneration,
  submitVideoGeneration,
  videoPath,
} from '../../../lib/video-generation-client.ts'
import type { VideoGenerationRequestBody } from '../../../lib/video-generation-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'

export async function nodeVideo(
  run: { workspaceId: string; projectId: string; profile: ModelCapability },
  input: Record<string, unknown>,
  id: string | null,
  verify: () => Promise<void>,
) {
  const { workspaceId, projectId, profile } = run
  const { modelId, configVersion } = profile
  const body = { ...input, expectedModel: { modelId, configVersion } } as VideoGenerationRequestBody
  const path = videoPath(workspaceId, projectId)
  const send = async () => {
    const confirmation = await confirmVideoGeneration(path, body)
    await verify()
    return submitVideoGeneration(path, body, confirmation)
  }
  async function resume() {
    try {
      return await recoverVideoGeneration(path, body)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'VIDEO_ORDER_NOT_FOUND')) throw error
      return send()
    }
  }
  const result = id ? await collectVideoGeneration(workspaceId, projectId, id) : await resume()
  const versions = result.registered.map((r) => r.version.versionId)
  const ok =
    result.generation?.kind === 'video' &&
    result.generation.artifacts.length === body.count &&
    versions.length === body.count
  return { invocation: result.invocation, output: ok ? versions.join('、') : '' }
}
