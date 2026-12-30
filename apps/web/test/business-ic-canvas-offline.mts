import { test as base } from '@playwright/test'

export const root = '/api/workbench/workspaces/w%201/workbenches/ic'
export const target = { workspaceId: 'w 1', projectId: 'p+1' }
export const models = root + '/projects/p%2B1/models'
export const archive = '/api/ic/canvas/w%201/canvases/c%2B1'
export const time = '2026-12-27T00:00:00Z'
export const denied = () => Response.json({ code: 'FORBIDDEN', message: '禁止访问' }, { status: 403 })
export const ok = (fields: object) => Response.json({ status: 'ok', ...fields })

type Reply = (path: string, init: RequestInit) => Response
type Call = [string, string, unknown?]

export const test = base.extend<{ http: { calls: Call[]; reply: Reply } }>({
  http: async ({ context }, use) => {
    await context.route('**/*', (route) => route.abort())
    const original = globalThis.fetch
    const http = { calls: [] as Call[], reply: denied as Reply }
    globalThis.fetch = async (url, init = {}) => {
      const path = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      const call: Call = [init.method ?? 'GET', path]
      if (init.body != null) call.push(typeof init.body === 'string' ? JSON.parse(init.body) : init.body)
      http.calls.push(call)
      return http.reply(path, init)
    }
    try {
      await use(http)
    } finally {
      globalThis.fetch = original
    }
  },
})

export function installGlobal(name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  return () => {
    if (previous) Object.defineProperty(globalThis, name, previous)
    else Reflect.deleteProperty(globalThis, name)
  }
}

export const profile = {
  profileKey: 'studio',
  modelId: 'local',
  provider: 'simulator',
  purpose: 'media.generate',
  configVersion: 2,
  displayName: '合成',
  capabilities: ['generation.image'],
  parameters: {},
  available: true,
  unavailableReason: null,
  rateLimit: null,
  authorization: { authorized: true, state: 'active' as const, expiresAt: null },
}
export const invocation = {
  ...profile,
  invocationId: 'order-1',
  credentialAlias: 'offline',
  status: 'running',
  inputDigest: 'a'.repeat(64),
  providerRequestId: null,
  cancelRequested: false,
  output: null,
  error: null,
  usage: null,
  createdAt: time,
  updatedAt: time,
  completedAt: null,
}
export const picture = { assetId: 'asset', versionId: 'v1' }
export const node = {
  id: 'pic',
  type: 'image',
  title: '原图',
  position: { x: 0, y: 0 },
  width: 240,
  height: 140,
  ports: [{ id: 'out', direction: 'output', mediaType: 'image' }],
  metadata: { assetReference: picture },
}
export const edge = { id: 'link', fromNodeId: 'pic', fromPortId: 'out', toNodeId: 'target', toPortId: 'in' }
export const project = {
  id: 'c+1',
  name: '合成',
  version: 3,
  status: 'active' as const,
  createdAt: time,
  updatedAt: time,
  deletedAt: null,
  document: {
    nodes: [node],
    edges: [],
    media: [],
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'blank' as const,
    showImageInfo: false,
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: false, width: 270 },
    agentPanel: { open: false, width: 360 },
  },
}
