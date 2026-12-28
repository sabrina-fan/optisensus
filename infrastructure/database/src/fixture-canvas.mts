type Row = Record<string, unknown>

type CanvasSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function seedCanvasProject(seed: CanvasSeed): Row {
  return {
    id: `canvas-${seed.label}-ic`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    name: '合成画布项目',
    status: 'active',
    version: 1,
    importIdentityDigest: null,
    document: {
      viewport: { x: 0, y: 0, k: 1 },
      backgroundMode: 'lines',
      showImageInfo: false,
      nodes: [],
      edges: [],
      media: [],
    },
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    deletedAt: null,
  }
}

export function canvasFixtureRows(seed: CanvasSeed): { canvasProjects: Row[] } {
  return { canvasProjects: [seedCanvasProject(seed)] }
}
