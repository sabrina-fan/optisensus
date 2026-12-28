import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { ModelGatewayController } from './model-gateway.controller.js'
import { ModelGatewayService } from './model-gateway.service.js'
import { executeHttpResult, routeParam } from './http-result.js'
import { isRecord } from './mp-005-contract.js'
import { invocationMoneyView } from './mp-005-views.js'
import { modelRouteOf } from './model-http.js'
import { VideoOrderApi } from './video-order-api.js'
const generate =
  'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate'
const video = generate + '/video'
function route(request: FastifyRequest) {
  return { ...modelRouteOf(request), projectId: routeParam(request, 'projectId') }
}
function respond(reply: FastifyReply, run: () => Promise<Record<string, unknown>>) {
  return executeHttpResult(reply, 'video.order_failed', async () => {
    const data = await run()
    const invocation = data.invocation
      ? invocationMoneyView(data.invocation, reply.request.headers['x-optisensus-money'])
      : undefined
    return { status: data.replayed === false ? 202 : 200, body: { status: 'ok', ...data, invocation } }
  })
}
@Controller()
export class ProjectGenerationController extends ModelGatewayController {
  constructor(
    @Inject(ModelGatewayService) models: ModelGatewayService,
    @Inject(VideoOrderApi) private readonly orders: VideoOrderApi,
  ) {
    super(models)
  }
  @Post(generate)
  override generateProjectArtifacts(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const body = req.body
    if (isRecord(body) && body.kind === 'video' && ['ic', 'cy'].includes(routeParam(req, 'workbench')))
      return respond(reply, () => this.orders.submit(route(req), body))
    return super.generateProjectArtifacts(req, reply)
  }
  @Post(video + '/quote')
  quote(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return respond(reply, () => this.orders.quote(route(req), req.body))
  }
  @Post(video + '/recover')
  recover(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return respond(reply, () => this.orders.recover(route(req), req.body))
  }
  @Post(video + '/cancel')
  cancel(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return respond(reply, () => this.orders.read(route(req), req.body, true))
  }
  @Post(video + '/collect')
  collect(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return respond(reply, () => this.orders.read(route(req), req.body, false))
  }
  @Get(video + '/orders')
  ordersOf(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return respond(reply, () => this.orders.history(route(req)))
  }
}
