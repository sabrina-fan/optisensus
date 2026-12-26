import { runAdapter } from '../adapter.mts'
import type { LogLevel } from '../../../apps/api/src/observability-log.ts'

const { ensureRequestTrace, withRequestTrace } =
  await import('../../../apps/api/src/observability-context.ts')
const { logStructured } = await import('../../../apps/api/src/observability-log.ts')
type Input = {
  trace: string
  level: LogLevel
  event: string
  fields: Record<string, unknown>
  error?: { message: string; code: string }
}

await runAdapter(({ trace, level, event, fields, error }: Input) => {
  const request = {}
  ensureRequestTrace(request, trace)
  const lines: unknown[] = []
  const original = { log: console.log, warn: console.warn, error: console.error }
  try {
    for (const channel of ['log', 'warn', 'error'] as const) {
      console[channel] = (line: string) => {
        const entry = JSON.parse(line) as Record<string, unknown>
        delete entry.ts
        lines.push({ channel, entry })
      }
    }
    if (error) fields.error = Object.assign(new Error(error.message), { code: error.code })
    withRequestTrace(request, () => logStructured(level, event, fields))
    return lines
  } finally {
    Object.assign(console, original)
  }
})
