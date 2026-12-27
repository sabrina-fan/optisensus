import { parseCanvasDocument, type CanvasDocument } from '../canvas/index.js'

export function withRenderNode(document: CanvasDocument, id: string, key: string, projectTitle: string) {
  const title = 'Popost · ' + projectTitle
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
  return parseCanvasDocument({ ...document, nodes: [...document.nodes, node] })
}
