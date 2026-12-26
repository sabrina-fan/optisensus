import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { AppModule } from './app.module.js'
import { installObservabilityHooks } from './observability-http-hooks.js'
import { logStructured } from './observability-log.js'
import { resolveBudgetUnconfiguredMode } from './budget-policy.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readRelease } from './release.js'
import { registerApiBodyParsers } from './request-body-parser.ts'
import { resolveApiUploadLimits } from './upload-limits.ts'

function installShutdown(app: NestFastifyApplication): void {
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    const force = setTimeout(() => process.exit(1), 5000)
    force.unref()
    try {
      await app.close()
      clearTimeout(force)
      process.exit(0)
    } catch (error) {
      clearTimeout(force)
      logStructured('error', 'api.stop_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      })
      process.exit(1)
    }
  }
  const requestStop = () => {
    void stop()
  }
  process.once('SIGTERM', requestStop)
  process.once('SIGINT', requestStop)
}

async function bootstrap() {
  resolveBudgetUnconfiguredMode(process.env)
  const config = resolveApiConfig(process.env)
  const limits = resolveApiUploadLimits(process.env)
  const adapter = new FastifyAdapter({ logger: false, bodyLimit: limits.json, maxParamLength: 2048 })
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: ['error', 'warn'],
    bodyParser: false,
  })
  registerApiBodyParsers(adapter.getInstance(), limits)
  installObservabilityHooks(adapter.getInstance())
  await app.listen(config.port, config.host)
  logStructured('info', 'api.ready', {
    host: config.host,
    port: config.port,
    release: readRelease(),
  })
  installShutdown(app)
}

bootstrap().catch((error: unknown) => {
  logStructured('error', 'api.start_failed', {
    reason: error instanceof Error ? error.message : 'unknown',
  })
  process.exit(1)
})
