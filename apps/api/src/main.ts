import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { AppModule } from './app.module.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readRelease } from './release.js'

async function bootstrap() {
  const config = resolveApiConfig(process.env)
  const adapter = new FastifyAdapter({ logger: false, bodyLimit: 100 * 1024 * 1024 })
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: ['error', 'warn'],
  })
  adapter
    .getInstance()
    .addContentTypeParser(
      ['application/pdf', 'application/octet-stream'],
      { parseAs: 'buffer', bodyLimit: 160_000_000 },
      (_request, body, done) => {
        done(null, body)
      },
    )
  await app.listen(config.port, config.host)
  console.log(
    JSON.stringify({
      event: 'api.ready',
      host: config.host,
      port: config.port,
      release: readRelease(),
    }),
  )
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
      console.error(
        JSON.stringify({
          event: 'api.stop_failed',
          reason: error instanceof Error ? error.message : 'unknown',
        }),
      )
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

bootstrap().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'api.start_failed',
      reason: error instanceof Error ? error.message : 'unknown',
    }),
  )
  process.exit(1)
})
