import { runAdapter } from '../adapter.mts'
import type { ObservabilityRecordRow } from '../../../apps/api/src/observability-records.ts'

const { auditExportRecord, requestDigestOf } = await import('../../../apps/api/src/observability-records.ts')
const { ensureRequestTrace, withRequestTrace } =
  await import('../../../apps/api/src/observability-context.ts')
const { logStructured } = await import('../../../apps/api/src/observability-log.ts')

type Input =
  | { request: unknown; row: Omit<ObservabilityRecordRow, 'requestDigest'> }
  | { traceId: string; events: { event: string; fields: Record<string, unknown> }[] }

await runAdapter(async (input: Input) => {
  if ('row' in input)
    return auditExportRecord({ ...input.row, requestDigest: requestDigestOf(input.request) })
  const request = {}
  ensureRequestTrace(request, input.traceId)
  const logs: Record<string, unknown>[] = []
  const original = console.log
  try {
    console.log = (line: string) => {
      const entry: Record<string, unknown> = JSON.parse(line)
      delete entry.ts
      logs.push(entry)
    }
    await withRequestTrace(request, async () => {
      for (const { event, fields } of input.events) {
        await Promise.resolve()
        logStructured('info', event, fields)
      }
    })
    return logs
  } finally {
    console.log = original
  }
})
