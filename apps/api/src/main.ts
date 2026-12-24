import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import type { FastifyInstance } from 'fastify'
import { AppModule } from './app.module.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readRelease } from './release.js'

function addBufferParser(fastify: FastifyInstance, contentType: string | string[], bodyLimit: number): void {
  fastify.addContentTypeParser(contentType, { parseAs: 'buffer', bodyLimit }, (_request, body, done) => {
    done(null, body)
  })
}

function registerBodyParsers(fastify: FastifyInstance): void {
  addBufferParser(fastify, ['application/pdf'], 160_000_000)
  for (const contentType of [
    'application/octet-stream',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'image/png',
    'image/jpeg',
    'image/webp',
  ]) {
    addBufferParser(fastify, contentType, 300_000_000)
  }
}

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
      console.error(
        JSON.stringify({
          event: 'api.stop_failed',
          reason: error instanceof Error ? error.message : 'unknown',
        }),
      )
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
  const config = resolveApiConfig(process.env)
  const adapter = new FastifyAdapter({ logger: false, bodyLimit: 100 * 1024 * 1024 })
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: ['error', 'warn'],
  })
  registerBodyParsers(adapter.getInstance())
  await app.listen(config.port, config.host)
  console.log(
    JSON.stringify({
      event: 'api.ready',
      host: config.host,
      port: config.port,
      release: readRelease(),
    }),
  )
  installShutdown(app)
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
