import { Controller, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader } from './http-result.js'
import { McpCanvasService } from './mcp-canvas.service.js'

@Controller()
export class McpCanvasController {
  constructor(@Inject(McpCanvasService) private readonly mcp: McpCanvasService) {}

  @Post('v1/mcp/canvas')
  call(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'mcp.request_failed', () =>
      this.mcp.handle(request.body, requestHeader(request, 'authorization')),
    )
  }
}
