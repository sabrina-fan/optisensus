import { prepareAnalysis } from './video-analysis.js'
import { inspect } from './media-inspect.js'
import { capture, analyze } from './media-project.js'
import { transcribe, videoSource, type MediaRequest, type Source, type Outcome } from './media-action.js'
import { asset, checkMarkup, imageBindings } from './media-assets.js'
import { turnId } from './media-dialog.js'
import { deniedMedia, fields, identifier, invalidMedia } from './media.js'
import { remakeDraft, bindShots } from './media-project.js'
import { boundScenes, describeProject, renderProject } from './media-render.js'

async function priorResult(req: MediaRequest, key: unknown, name: string) {
  const { store, canvas } = req
  const { workspaceId, ownerNamespace, workbench, userId } = req.scope
  const scope = { workspaceId, ownerNamespace, workbench, userId }
  const canvasId = canvas.id
  const receipt = await store.readTurn({ scope, canvasId, id: turnId(scope, canvasId, identifier(key)) })
  if (!receipt) return deniedMedia()
  const tool = receipt.body.toolResults.at(-1)
  const grantId = receipt.conversation.grantId
  if (!grantId || !isSuccessful(tool, name)) return deniedMedia()
  const binding = Reflect.get(receipt.conversation, 'media') as MediaRequest['binding'] | undefined
  if (binding?.projectId !== req.route.projectId) return deniedMedia()
  req.binding.parentGrantId = grantId
  const grant = await store.getGrant({ scope, canvasId, grantId })
  if (grant?.status !== 'active') return deniedMedia()
  if (name === 'popost_render') await checkApplied(req, receipt.body.change?.id)
  return tool.result
}
async function checkApplied({ store, scope, canvas }: MediaRequest, changeId: string | undefined) {
  const canvasId = canvas.id

  if (!changeId) return deniedMedia()
  const change = await store.getChange({ scope, canvasId, changeId })
  if (change?.status !== 'applied') return deniedMedia()
}

export async function prepareMedia(req: MediaRequest) {
  const { name, options, args } = req
  if (name === 'popost_render') {
    fields(options, [])
    const scenes = await boundScenes(req)
    return () => renderProject(req, scenes)
  }
  if (name === 'hypit_build_svml') {
    fields(options, ['images'])
    for (const { id } of imageBindings(options.images)) await asset(req, id, ['image'])
    return () => checkMarkup(req)
  }
  if (name === 'popost_get_project') {
    fields(options, [])
    const node = req.canvas.document.nodes.find((item) => item.id === args.nodeId)
    const prior = await priorResult(req, node?.metadata.popostTurnKey, 'popost_render')
    if (prior.nodeId !== node?.id) deniedMedia()
    return () => describeProject(req, prior)
  }
  return prepareVideo(req)
}
async function prepareVideo(req: MediaRequest) {
  const { name, options, args } = req
  const video = await videoSource(req)
  if (name === 'analyze_video') return prepareAnalysis(req, video)
  if (name === 'popost_remake') {
    fields(options, ['analysisTurnKey'])
    const prior = await priorResult(req, options.analysisTurnKey, 'popost_analyze_reference')
    if (prior.nodeId !== args.referenceNodeId || prior.sourceVersion !== video.versionId) deniedMedia()
    const shots = await bindShots(req)
    return () => remakeDraft(req, prior, shots)
  }
  validateVideoOptions(req)
  return () => executeMedia(req, video)
}

function validateVideoOptions({ name, options }: MediaRequest) {
  if (name === 'popost_capture_depth') {
    fields(options, ['profileKey', 'frameCount', 'frameIntervalMs'])
    identifier(options.profileKey)
    if (!Number.isSafeInteger(options.frameCount) || !Number.isSafeInteger(options.frameIntervalMs))
      invalidMedia()
  } else if (name === 'hypit_transcribe_video') identifier(fields(options, ['profileKey']).profileKey)
  else fields(options, [])
}
async function executeMedia(req: MediaRequest, source: Source): Promise<Outcome> {
  if (req.name === 'hypit_media_inspect') return inspect(req, source)
  if (req.name === 'popost_capture_depth') return capture(req, source)
  if (req.name === 'popost_analyze_reference') return analyze(req, source)
  if (req.name === 'hypit_transcribe_video') return transcribe(req, source)
  return invalidMedia()
}

function isSuccessful(
  tool: { name: string; result: Record<string, unknown> } | undefined,
  name: string,
): tool is { name: string; result: Record<string, unknown> } {
  return tool?.name === name && tool.result.status === 'succeeded'
}
