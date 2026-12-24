import type { ModelWorkbench, ModelWebServices } from './sh-004-models-web-services.mts'

export type LogEntry = Record<string, unknown>
export type TraceRecord = Record<string, unknown>

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function parseLogEntries(output: string): LogEntry[] {
  const entries: LogEntry[] = []
  for (const line of output.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        entries.push(parsed as LogEntry)
      }
    } catch {
      // 忽略非结构化输出行
    }
  }
  return entries
}

export async function waitForLogs(
  services: ModelWebServices,
  predicate: (entries: LogEntry[]) => boolean,
  timeoutMs = 8_000,
): Promise<LogEntry[]> {
  const deadline = Date.now() + timeoutMs
  let last: LogEntry[] = []
  while (Date.now() < deadline) {
    last = parseLogEntries(services.apiOutput())
    if (predicate(last)) return last
    await delay(100)
  }
  throw new Error(`等待模型审计日志超时: ${JSON.stringify(last.slice(-6))}`)
}

export async function waitForTrace(
  services: ModelWebServices,
  workbench: ModelWorkbench,
  traceId: string,
  predicate: (records: TraceRecord[]) => boolean,
  timeoutMs = 10_000,
): Promise<TraceRecord[]> {
  const path = `/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/${workbench}/observability/traces/${encodeURIComponent(traceId)}`
  const deadline = Date.now() + timeoutMs
  let last: TraceRecord[] = []
  while (Date.now() < deadline) {
    const response = await fetch(`${services.apiBase}${path}`, {
      headers: { Cookie: services.ownerCookie, Accept: 'application/json' },
    })
    if (response.status === 200) {
      const payload = (await response.json()) as { records?: TraceRecord[] }
      last = Array.isArray(payload.records) ? payload.records : []
      if (predicate(last)) return last
    } else if (response.status !== 404) {
      throw new Error(`追踪查询失败: ${response.status} ${await response.text()}`)
    }
    await delay(120)
  }
  throw new Error(`等待模型审计追踪超时 ${traceId}: ${JSON.stringify(last)}`)
}

export function stringField(entry: LogEntry, key: string): string {
  const value = entry[key]
  return typeof value === 'string' ? value : ''
}

export function numberField(entry: LogEntry, key: string): number | undefined {
  const value = entry[key]
  return typeof value === 'number' ? value : undefined
}
