import { Controller, Delete, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { IdentityService } from './identity.service.js'

@Controller()
export class IdentityController {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private cookie(request: FastifyRequest): string | undefined {
    return requestHeader(request, 'cookie')
  }

  @Post('api/auth/sign-up/email')
  signUpEmail(@Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () => this.identity.signUp())
  }

  @Post('api/auth/sign-up')
  signUp(@Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () => this.identity.signUp())
  }

  @Post('api/auth/sign-in/email')
  signIn(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () => this.identity.signIn(request.body))
  }

  @Post('api/auth/sign-out')
  signOut(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.signOut(this.cookie(request)),
    )
  }

  @Get('api/auth/get-session')
  getSession(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.getSession(this.cookie(request)),
    )
  }

  @Get('api/auth/session')
  session(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.getSession(this.cookie(request)),
    )
  }

  @Post('api/auth/change-password')
  changePassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.changePassword(this.cookie(request), request.body),
    )
  }

  @Post('api/auth/forgot-password')
  forgotPassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.requestPasswordReset(request.body),
    )
  }

  @Post('api/auth/request-password-reset')
  requestPasswordReset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.requestPasswordReset(request.body),
    )
  }

  @Post('api/auth/reset-password')
  resetPassword(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.resetPassword(request.body),
    )
  }

  @Post('v1/admin/users')
  createUser(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.createUser(request.body, this.cookie(request)),
    )
  }

  @Get('v1/admin/password-reset-requests')
  listResetRequests(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.listResetRequests(this.cookie(request)),
    )
  }

  @Post('v1/admin/password-reset-requests/:id/approve')
  approveReset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.reviewReset(routeParam(request, 'id'), 'approve', this.cookie(request)),
    )
  }

  @Post('v1/admin/password-reset-requests/:id/reject')
  rejectReset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.reviewReset(routeParam(request, 'id'), 'reject', this.cookie(request)),
    )
  }

  @Post('v1/admin/bootstrap')
  bootstrapPlatformAdmin(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.bootstrapPlatformAdmin(
        request.body,
        requestHeader(request, 'x-optisensus-bootstrap-token'),
      ),
    )
  }

  @Post('v1/admin/platform-admins')
  grantPlatformAdmin(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.grantPlatformAdmin(request.body, this.cookie(request)),
    )
  }

  @Delete('v1/admin/platform-admins/:userId')
  revokePlatformAdmin(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.revokePlatformAdmin(routeParam(request, 'userId'), this.cookie(request)),
    )
  }

  @Get('v1/workbench')
  workbench(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.workbench(this.cookie(request)),
    )
  }

  @Get('v1/workbench/me')
  workbenchMe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'identity.request_failed', () =>
      this.identity.workbench(this.cookie(request)),
    )
  }
}
