const taskPath = '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/t'

const initialTask = {
  id: 't',
  projectId: 'p',
  kind: 'narration',
  name: '样例',
  script: '早上好。',
  scene: '公园',
  speed: 4.2,
  budget: 500,
  spent: 0,
  libraryId: 'initial',
  libraryName: '原素材',
  materialRevision: 'r1',
  modelProfileKey: null,
  modelConfigVersion: null,
  version: 7,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  segments: [],
}

function materialTask() {
  return { ...initialTask, modelParameters: {}, media: { person: null, voice: null } }
}

type MaterialTask = ReturnType<typeof materialTask>
type MaterialBody = { libraryId: string; expectedVersion?: unknown }
type MaterialServer = { writes: unknown[]; task: MaterialTask; unexpected: unknown[] }
type FetchInput = Parameters<typeof fetch>[0]
type FetchInit = Parameters<typeof fetch>[1]
type MaterialWriteInit = RequestInit & { method: 'POST'; body: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseMaterial(raw: string): { raw: unknown; body?: MaterialBody } {
  const rawValue: unknown = JSON.parse(raw)
  if (!isRecord(rawValue) || typeof rawValue.libraryId !== 'string') return { raw: rawValue }
  const body: MaterialBody = { libraryId: rawValue.libraryId }
  if (Object.hasOwn(rawValue, 'expectedVersion')) body.expectedVersion = rawValue.expectedVersion
  return { raw: rawValue, body }
}

function isMaterialWrite(path: FetchInput, init: FetchInit): init is MaterialWriteInit {
  return path === taskPath + '/apply-library' && init?.method === 'POST' && typeof init.body === 'string'
}

function materialWrite(server: MaterialServer, raw: string): Response {
  const parsed = parseMaterial(raw)
  server.writes.push(parsed.raw)
  if (!parsed.body) return new Response(null, { status: 400 })
  // 旧 HTTP 调用缺少版本时仍会写入，必须能复现覆盖。
  if (parsed.body.expectedVersion !== undefined && parsed.body.expectedVersion !== server.task.version)
    return Response.json({ code: 'JM_TASK_CONFLICT', message: '任务已变化' }, { status: 409 })
  server.task.libraryId = parsed.body.libraryId
  server.task.version++
  return Response.json({ status: 'ok', task: server.task })
}

export function materialServer() {
  const server: MaterialServer = { writes: [], task: materialTask(), unexpected: [] }
  globalThis.fetch = async (path, init) => {
    if (path === taskPath && init?.method === 'GET') return Response.json({ status: 'ok', task: server.task })
    if (!isMaterialWrite(path, init)) {
      server.unexpected.push(path)
      throw new Error('意外请求')
    }
    return materialWrite(server, init.body)
  }
  return server
}
