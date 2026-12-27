import { assistantFail } from './errors.js'
import { asset } from './media-assets.js'
import { authorized, fields, identifier, invalidMedia } from './media-fields.js'
import { generationArgs, generationSources, type GenerationKind } from './generation-fields.js'
import type { MediaRequest, Outcome } from './media-action.js'
import type { GenerationInput } from './generation-types.js'
import { prepareAudio } from './generation-audio.js'
import { prepareVisual } from './generation-visual.js'
import { generationGraph, validateGenerationGraph } from './generation-graph.js'

async function selection({ scope, services, options }: MediaRequest, kind: GenerationKind) {
  const data = fields(options, ['profileKey', 'expectedModel', 'generationMode'])
  const profileKey = identifier(data.profileKey)
  const { modelId, configVersion } = fields(data.expectedModel, ['modelId', 'configVersion'])
  const { generationMode } = data
  if (generationMode !== 'draft' && generationMode !== 'execute') return invalidMedia()
  const purpose = kind === 'audio' ? 'speech.synthesize' : 'media.generate'
  const profiles = await services.gateway.listCapabilities(scope, scope.userId, { purpose })
  const [profile, duplicate] = profiles.filter((p) => p.purpose === purpose && p.profileKey === profileKey)
  if (
    duplicate ||
    !profile?.available ||
    profile.modelId !== modelId ||
    profile.configVersion !== configVersion ||
    !authorized(profile.authorization)
  )
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '生成档案不可用或版本变化')
  return { profile, draft: generationMode === 'draft' }
}

async function sourcesOf(req: MediaRequest, args: GenerationInput['args']) {
  const allowedNodeIds = new Set(req.allowedNodeIds)
  const nodes = generationSources({ document: req.canvas.document, allowedNodeIds }, req.name, args)
  const references: GenerationInput['references'] = []
  for (const node of nodes) {
    if (node.type === 'text') continue
    const sample = await asset(req, node.id, ['image', 'panorama', 'video', 'audio'])
    const role =
      node.type === 'video' ? 'video_reference' : node.type === 'audio' ? 'audio_reference' : 'reference'
    references.push({ role, assetId: sample.assetId, versionId: sample.assetVersionId })
  }
  return references
}

export async function prepareGeneration(req: MediaRequest, kind: GenerationKind) {
  const args = generationArgs(kind, req.args)
  const { profile, draft } = await selection(req, kind)
  const defaultVoice = profile.parameters.voice?.default
  if (kind === 'audio' && args.voice === undefined && typeof defaultVoice === 'string')
    args.voice = defaultVoice
  const references = await sourcesOf(req, args)
  const input: GenerationInput = { req, args, profile, kind, references, models: req.services.models }
  validateGenerationGraph(input)
  const run = kind === 'audio' ? await prepareAudio(input) : await prepareVisual(input)
  const { profileKey, modelId, configVersion } = profile
  const details = { kind, profileKey, modelId, configVersion, count: args.count ?? 1 }
  return async () => {
    if (draft) {
      const outcome: Outcome = { status: 'draft', ...details }
      return { outcome, change: generationGraph(input, null) }
    }
    const execution = await run()
    const outcome: Outcome = { ...execution, ...details }
    if (execution.status !== 'succeeded') return { outcome }
    req.binding.outputs = execution.artifacts.map(({ assetId, versionId }) => ({ assetId, versionId }))
    return { outcome, change: generationGraph(input, execution) }
  }
}
