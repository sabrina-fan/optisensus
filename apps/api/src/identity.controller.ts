import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { AuthError } from '@optisensus/database'
import { IdentityConfigError } from './identity-config.js'
import { IdentityService, type IdentityResult } from './identity.service.js'

function headerValue(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined
}

@Controller()
export class IdentityController {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private send(
    reply: FastifyReply,
    status: number,
    body: unknown,
    headers?: Record<string, string | string[]>,
  ): void {
    reply.header('Cache-Control', 'no-store')
    if (headers) {
      for (const [name, value] of Object.entries(headers)) reply.header(name, value)
    }
    reply.code(status).type('application/json; charset=utf-8').send(body)
  }

  private fail(reply: FastifyReply, error: unknown): void {
    if (error instanceof AuthError) {
      this.send(reply, error.status, { code: error.code, message: error.message })
      return
    }
    if (error instanceof IdentityConfigError) {
      this.send(reply, error.status, { code: error.code, message: error.message })
      return
    }
    console.error(
      JSON.stringify({
        event: 'identity.request_failed',
        errorName: error instanceof Error ? error.name : 'Unknown',
      }),
    )
    this.send(reply, 500, { code: 'INTERNAL_ERROR', message: '服务暂时无法处理请求' })
  }

  private async execute(reply: FastifyReply, action: () => Promise<IdentityResult>): Promise<void> {
    try {
      const result = await action()
      this.send(reply, result.status, result.body, result.headers)
    } catch (error) {
      this.fail(reply, error)
    }
  }

  private cookie(request: FastifyRequest): string | undefined {
    return headerValue(request.headers.cookie)
  }

  private authorization(request: FastifyRequest): string | undefined {
    return headerValue(request.headers.authorization)
  }

  private adminHeader(request: FastifyRequest): string | undefined {
    return headerValue(request.headers['x-optisensus-admin-token'])
  }

  @Post('api/auth/sign-up/email')
  signUpEmail(@Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.signUp())
  }

  @Post('api/auth/sign-up')
  signUp(@Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.signUp())
  }

  @Post('api/auth/sign-in/email')
  signIn(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.signIn(request.body))
  }

  @Post('api/auth/sign-out')
  signOut(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.signOut(this.cookie(request)))
  }

  @Get('api/auth/get-session')
  getSession(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.getSession(this.cookie(request)))
  }

  @Get('api/auth/session')
  session(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.getSession(this.cookie(request)))
  }

  @Post('api/auth/change-password')
  changePassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.changePassword(this.cookie(request), request.body))
  }

  @Post('api/auth/forgot-password')
  forgotPassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.requestPasswordReset(request.body))
  }

  @Post('api/auth/request-password-reset')
  requestPasswordReset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.requestPasswordReset(request.body))
  }

  @Post('api/auth/reset-password')
  resetPassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.resetPassword(request.body))
  }

  @Post('v1/admin/users')
  createUser(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () =>
      this.identity.createUser(request.body, this.authorization(request), this.adminHeader(request)),
    )
  }

  @Get('v1/admin/password-reset-requests')
  listResetRequests(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () =>
      this.identity.listResetRequests(this.authorization(request), this.adminHeader(request)),
    )
  }

  @Post('v1/admin/password-reset-requests/:id/approve')
  approveReset(
    @Param('id') id: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    return this.execute(reply, () =>
      this.identity.reviewReset(id, 'approve', this.authorization(request), this.adminHeader(request)),
    )
  }

  @Post('v1/admin/password-reset-requests/:id/reject')
  rejectReset(
    @Param('id') id: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    return this.execute(reply, () =>
      this.identity.reviewReset(id, 'reject', this.authorization(request), this.adminHeader(request)),
    )
  }

  @Get('v1/workbench')
  workbench(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.workbench(this.cookie(request)))
  }

  @Get('v1/workbench/me')
  workbenchMe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.workbench(this.cookie(request)))
  }

  @Get('v1/workbench/platform-probe')
  platformProbe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.execute(reply, () => this.identity.platformProbe(this.cookie(request)))
  }
}
