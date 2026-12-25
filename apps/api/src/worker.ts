import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { logStructured } from './observability-log.js'
import { WORKER_CONFIG, type WorkerConfig } from './worker-config.js'
import { WorkerModule } from './worker-module.js'
import { WorkerRunner } from './worker-runner.service.js'

function installShutdown(
  app: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>,
  runner: WorkerRunner,
  config: WorkerConfig,
): void {
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    const completed = await runner.stop(config.shutdownGraceMs).catch(() => false)
    if (!completed) {
      logStructured('warn', 'worker.shutdown_timeout', {
        workerId: config.workerId,
        graceMs: config.shutdownGraceMs,
      })
      process.exit(0)
    }
    try {
      await app.close()
      logStructured('info', 'worker.stopped', { workerId: config.workerId })
      process.exit(0)
    } catch (error) {
      logStructured('error', 'worker.stop_failed', {
        workerId: config.workerId,
        errorName: error instanceof Error ? error.name : 'Unknown',
      })
      process.exit(1)
    }
  }
  process.once('SIGTERM', () => {
    void stop()
  })
  process.once('SIGINT', () => {
    void stop()
  })
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn'],
  })
  const config = app.get<WorkerConfig>(WORKER_CONFIG)
  const runner = app.get(WorkerRunner)
  installShutdown(app, runner, config)
  runner.start()
  logStructured('info', 'worker.ready', {
    workerId: config.workerId,
    pid: process.pid,
    pollIntervalMs: config.pollIntervalMs,
    leaseMs: config.leaseMs,
    rebindIntervalMs: config.rebindIntervalMs,
    shutdownGraceMs: config.shutdownGraceMs,
  })
}

bootstrap().catch((error: unknown) => {
  logStructured('error', 'worker.start_failed', {
    errorName: error instanceof Error ? error.name : 'Unknown',
  })
  process.exit(1)
})
