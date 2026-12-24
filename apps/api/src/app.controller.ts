import { Controller, Get, Header, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { FastifyReply } from 'fastify'
import { logStructured } from './observability-log.js'
import { checkPlatformReadiness, resolveApiConfig } from './platform-readiness.js'
import { readRelease } from './release.js'

@Controller()
export class AppController {
  private readonly config = resolveApiConfig(process.env)

  @Get('health')
  @Header('Cache-Control', 'no-store')
  health() {
    return { status: 'ok', service: 'optisensus-api', release: readRelease() }
  }

  @Get('ready')
  async ready(@Res() reply: FastifyReply): Promise<void> {
    const traceId = randomUUID()
    const result = await checkPlatformReadiness(this.config.platform, traceId)
    const upstream = result.upstream
    logStructured('info', 'api.readiness', {
      traceId,
      status: result.body.status,
      workerReady: result.body.workerReady,
      httpStatus: result.httpStatus,
      ...(result.body.code ? { code: result.body.code } : {}),
      ...(upstream ? { upstreamHttpStatus: upstream.httpStatus } : {}),
      ...(upstream?.code ? { upstreamCode: upstream.code } : {}),
    })
    reply
      .header('Cache-Control', 'no-store')
      .code(result.httpStatus)
      .type('application/json; charset=utf-8')
      .send(result.body)
  }
}
