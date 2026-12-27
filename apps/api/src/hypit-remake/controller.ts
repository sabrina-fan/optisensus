import { Controller, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { accessFail, type AccessResult } from '../access-policy.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { CanvasService } from '../canvas-http.service.js'
import { frameMediaRuntime } from '../canvas-frame-job.js'
import { IdentityService } from '../identity.service.js'
import { PlatformAssetsClient } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { PlatformGatewayService } from '../platform-gateway.service.js'
import { PopostPlatformService } from '../popost/platform.service.ts'
import { RemakePlanContextService } from '../remake-plan/context.service.ts'
import type { RemakePlanHttpScope, RemakeRoute } from '../remake-plan/types.ts'
import { isRecord } from '../mp-005-contract-base.js'
import { diagnosticOf } from '../hypit/errors.ts'
import { video, identifier, importLink, invalid, type Video } from './assets.ts'
import { writeCanvas } from './canvas.ts'
import { direct } from './direct.ts'
import { transcribe, generate, Waiting } from './gateway.ts'
import { inspectVideo, probeVideoSize, type SampleCache } from './inspect.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit'
function duration(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 3600) invalid()
  return value
}
function interval(value: unknown): 'normal' | 'detailed' | 'original' {
  if (value !== 'normal' && value !== 'detailed' && value !== 'original') invalid()
  return value
}
function targetSeconds(value: Record<string, unknown>) {
  const seconds = value.targetSeconds ?? value.seconds ?? 0
  return duration(seconds)
}
function options(body: Record<string, unknown>) {
  const { brief = '', language = 'zh', mode = 'normal' } = body
  if (typeof brief !== 'string' || brief.length > 10000) invalid()

  if (typeof language !== 'string' || !/^(?:[a-z]{2,3})?$/u.test(language)) invalid()

  return {
    brief,
    targetSeconds: targetSeconds(body),
    language,
    mode: interval(mode),
    run: identifier(body.run),
    vision: identifier(body.vision),
    director: identifier(body.director),
    speechVersion: body.speechVersion,
    speech: language ? identifier(body.speech) : '',
  }
}

type Operation = (
  scope: RemakePlanHttpScope,
  body: Record<string, unknown>,
  route: RemakeRoute,
) => Promise<AccessResult>

@Controller()
export class HypitController {
  private readonly speechPins = new Map<string, string>()
  private readonly samples: SampleCache = new Map()
  constructor(
    @Inject(RemakePlanContextService) private readonly context: RemakePlanContextService,
    @Inject(AssetDatabaseService) private readonly database: AssetDatabaseService,
    @Inject(PopostPlatformService) private readonly storage: PopostPlatformService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}
  @Inject(CanvasService) private readonly canvasService!: CanvasService
  @Inject(IdentityService) private readonly identity!: IdentityService

  private handle(request: FastifyRequest, reply: FastifyReply, action: string, operation: Operation) {
    const route = {
      workspaceId: routeParam(request, 'workspaceId'),
      workbench: routeParam(request, 'workbench'),
      projectId: routeParam(request, 'projectId'),
      cookieHeader: requestHeader(request, 'cookie'),
    }
    return executeHttpResult(reply, 'hypit.request_failed', () =>
      this.context.run(route, 'hypit.' + action, true, async (scope) => {
        if (!isRecord(request.body)) invalid()
        try {
          return await operation(scope, request.body, route)
        } catch (error) {
          if (error instanceof Waiting) return { status: 202, body: { stage: error.message } }
          const diagnostic = diagnosticOf(error)
          if (diagnostic.code === 'MEDIA_TIMEOUT') return { status: 202, body: { stage: diagnostic.message } }
          if (diagnostic.code === 'PROCESS_FAILED') throw error
          accessFail(diagnostic.code, diagnostic.message, 422, 'hypit_failed')
        }
      }),
    )
  }

  @Post(base + '/import')
  importVideo(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.handle(req, reply, 'import', async (scope, body) => {
      const source = await importLink(await this.database.store(), scope, this.storage, body.url)
      return { status: 201, body: { source } }
    })
  }

  @Post(base + '/canvas')
  canvas(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.handle(req, reply, 'canvas', async (scope, body, route) => {
      const store = await this.database.store()
      const source = await video(store, scope, body.source)
      const result = body.result ? await video(store, scope, body.result) : undefined
      const sourceMedia = await this.mediaOf(scope, source)
      const resultMedia = result ? await this.mediaOf(scope, result) : undefined
      return writeCanvas(this.canvasService, route, body, sourceMedia, resultMedia)
    })
  }

  @Post(base + '/analyze')
  analyze(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.handle(req, reply, 'analyze', async (scope, body) => {
      const source = await video(await this.database.store(), scope, body.source)
      const plan = await this.run(scope, source, options(body))
      return { status: 200, body: { plan } }
    })
  }

  private inspection(scope: RemakePlanHttpScope, source: Video) {
    const platform = new PlatformAssetsClient(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
    const { media, mediaContext, caller } = frameMediaRuntime({ identity: this.identity, platform, scope })
    return { media, context: mediaContext, caller, source, assets: this.gateway.forAssets() }
  }

  private async run(scope: RemakePlanHttpScope, source: Video, input: ReturnType<typeof options>) {
    const inspection = this.inspection(scope, source)
    const { assets } = inspection
    const context = {
      scope,
      storage: this.storage,
      gateway: this.gateway,
      assets,
      run: input.run,
      speechPins: this.speechPins,
      speechVersion: input.speechVersion,
    }
    const reuse = { run: input.run, projectId: scope.projectId, samples: this.samples }
    return inspectVideo({ ...inspection, reuse }, input.mode, async (evidence) => {
      const grant = { objectVersion: source.versionId, sha256: source.sha256, byteSize: source.byteSize }
      const transcript = await transcribe(context, grant, input.speech, input.language)
      return direct(evidence, input, transcript, (turn) =>
        generate(context, turn.frames.length ? input.vision : input.director, turn),
      )
    })
  }

  private async mediaOf(scope: RemakePlanHttpScope, value: Video) {
    const { probe, durationMs } = await probeVideoSize(this.inspection(scope, value))
    return {
      ...value,
      width: probe.width,
      height: probe.height,
      durationMs,
    }
  }
}
