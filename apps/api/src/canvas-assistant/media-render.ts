import { AccessError } from '../access-policy.js'
import { isRecord } from '../mp-005-contract.js'
import { randomUUID } from 'node:crypto'
import type { detailView, renderView } from '../popost/views.js'
import { parseCanvasDocument } from '../canvas/index.js'
import type { MediaRequest, Outcome } from './media-action.js'
import { asset } from './media-assets.js'
import { business } from './media-project.js'
import { renderScenes, dimensions } from './media-scenes.js'
import { deniedMedia, identifier } from './media.js'

type Project = ReturnType<typeof detailView>
type Render = ReturnType<typeof renderView>
export async function boundScenes(req: MediaRequest) {
  const scenes = []
  for (const { media, audio, ...scene } of renderScenes(req.args)) {
    const visualVersionId = media ? (await asset(req, media, ['image', 'video'])).assetVersionId : null
    const audioVersionId = audio ? (await asset(req, audio, ['audio'])).assetVersionId : null
    scenes.push({ ...scene, visualVersionId, audioVersionId })
  }
  return scenes
}

export async function renderProject(
  req: MediaRequest,
  scenes: Awaited<ReturnType<typeof boundScenes>>,
): Promise<Outcome> {
  const {
    args,
    services: { popost },
    route,
    key,
  } = req
  const ratio = typeof args.ratio === 'string' ? args.ratio : args.format === 'video' ? '9:16' : '4:5'
  const spec = {
    ...dimensions.get(ratio),
    format: args.format === 'video' ? 'video' : 'graphic',
    voice: { enabled: false },
    scenes,
    script: args.script,
    style: args.style,
  }
  const {
    project: { popostId },
  } = business<Project>(await popost.createProject(route, { requestKey: key, name: args.title, spec }))
  const render = await submitRender(req, popostId)
  const { status, renderId, errorCode } = render
  if (status !== 'succeeded') return { status, popostId, renderId, code: errorCode }
  const output = render.manifest.output
  const pages = isRecord(output) && Array.isArray(output.pages) ? output.pages.length : undefined
  return { status, popostId, renderId, ratio, pages, version: 1, nodeId: 'text-' + randomUUID() }
}

async function submitRender({ services: { popost }, route, key }: MediaRequest, popostId: string) {
  try {
    const response = await popost.createRender(route, popostId, {
      requestKey: key,
      engine: 'self',
      version: 1,
    })
    return business<{ render: Render }>(response).render
  } catch (error) {
    if (!(error instanceof AccessError) || error.status < 422) throw error
    const { renders } = business<{ renders: Render[] }>(await popost.listRenders(route, popostId))
    const failed = renders.find(
      (r) => r.requestKey === key && r.version === 1 && r.kind === 'render' && r.status === 'failed',
    )
    if (!failed) throw error
    return failed
  }
}

export function projectChange(req: MediaRequest, grantId: string, outcome: Outcome) {
  const { canvas, key } = req
  const id = identifier(outcome.nodeId)
  const title = 'Popost · ' + String(req.args.title)
  const node = {
    id,
    type: 'text',
    title,
    position: { x: 0, y: 0 },
    width: 340,
    height: 200,
    ports: [{ id: 'out', direction: 'output', mediaType: 'text' }],
    metadata: { content: title, status: 'success', popostTurnKey: key },
  }
  const beforeDocument = canvas.document
  const afterDocument = parseCanvasDocument({ ...beforeDocument, nodes: [...beforeDocument.nodes, node] })
  const summary = '添加可回读的 Popost 工程节点'
  const operations = [{ tool: req.name, kind: 'write' as const, targetIds: [id], summary }]
  return {
    scope: req.scope,
    canvasId: canvas.id,
    grantId,
    baseVersion: canvas.version,
    summary,
    operations,
    beforeDocument,
    afterDocument,
  }
}

export async function describeProject(
  req: MediaRequest,
  previous: Record<string, unknown>,
): Promise<Outcome> {
  if (previous.nodeId !== req.args.nodeId) deniedMedia()
  const popostId = identifier(previous.popostId)
  const { version, renders } = business<Project>(await req.services.popost.getProject(req.route, popostId))
  if (
    version.version !== previous.version ||
    !renders.some((r) => r.renderId === previous.renderId && r.status === 'succeeded')
  )
    deniedMedia()
  const { spec } = version
  const scenes = spec.scenes.map(({ heading, body, seconds, visualVersionId, audioVersionId }) => ({
    heading,
    body,
    seconds,
    hasMedia: !!visualVersionId,
    hasAudio: !!audioVersionId,
  }))
  return {
    status: 'succeeded',
    title: version.name,
    ratio: previous.ratio,
    format: spec.format === 'video' ? 'video' : 'carousel',
    script: spec.script,
    style: spec.style,
    voice: spec.voice.enabled ? 'system' : 'silent',
    scenes,
  }
}
