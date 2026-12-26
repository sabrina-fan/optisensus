import { isRenderError } from './errors.ts'
import { resolveRenderWorkerConfig } from './worker-config.ts'
import { startRenderWorkerServer, type RenderWorkerServer } from './worker-server.ts'

function failureSummary(error: unknown): string {
  if (isRenderError(error)) {
    return [error.code, error.message, error.detail].filter((part) => part !== undefined).join(' ')
  }
  if (error instanceof Error) return error.message
  return 'unknown'
}

async function main(): Promise<void> {
  const config = resolveRenderWorkerConfig(process.env)
  let server: RenderWorkerServer
  try {
    server = await startRenderWorkerServer(config)
  } catch (error) {
    process.stderr.write(`render-worker start failed: ${failureSummary(error)}\n`)
    process.exitCode = 1
    return
  }
  let shuttingDown = false
  const shutdown = (): void => {
    if (shuttingDown) return
    shuttingDown = true
    const timer = setTimeout(() => {
      process.exit(0)
    }, config.shutdownGraceMs + 2_000)
    timer.unref?.()
    void server
      .close()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        process.exit(0)
      })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  process.once('SIGHUP', shutdown)
  process.stdout.write(`${JSON.stringify({ event: 'render-worker.ready' })}\n`)
}

void main().catch((error: unknown) => {
  process.stderr.write(`render-worker failed: ${failureSummary(error)}\n`)
  process.exitCode = 1
})
