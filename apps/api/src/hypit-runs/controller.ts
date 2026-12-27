import { HypitPublisher } from './publisher.js'
import { HypitWorker } from './worker.js'
import { Controller, Inject, Post, Get, Req, Res } from '@nestjs/common'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { AccessError } from '../access-policy.js'
import { RemakePlanContextService } from '../remake-plan/context.service.js'
import { HypitRunStore } from '../asset-store-hypit-runs.js'
import { HypitSources } from './snapshot.js'
import { draftView, view, fields, id, parseSource, positive, requireExecution, stale } from './policy.js'
import { scopeOf, type Scope } from './types.js'

@Controller('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds')
export class HypitRunsController {
  constructor(
    @Inject(HypitPublisher) private readonly publisher: HypitPublisher,
    @Inject(HypitWorker) private readonly worker: HypitWorker,
    @Inject(RemakePlanContextService) private readonly context: RemakePlanContextService,
    @Inject(HypitSources) private readonly sources: HypitSources,
    @Inject(HypitRunStore) private readonly store: HypitRunStore,
  ) {}
  private handle(
    req: FastifyRequest,
    res: FastifyReply,
    action: string,
    work: (scope: Scope) => Promise<Record<string, unknown>>,
  ) {
    const route = {
      workspaceId: routeParam(req, 'workspaceId'),
      workbench: routeParam(req, 'workbench'),
      projectId: routeParam(req, 'projectId'),
      cookieHeader: requestHeader(req, 'cookie'),
    }
    return executeHttpResult(res, 'hypit.build_failed', () =>
      this.context.run(route, 'hypit.build.' + action, true, async (scope) => ({
        status: action === 'submit' ? 202 : 200,
        body: { status: 'ok', ...(await work(scopeOf(scope))) },
      })),
    )
  }
  @Post('prepare')
  prepare(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'prepare', async (scope) => {
      const snapshot = await this.sources.prepare(scope, parseSource(req.body))
      return { draft: draftView(await this.store.prepare(scope, snapshot)) }
    })
  }
  @Post()
  submit(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'submit', async (scope) => {
      const body = fields(req.body, ['draftId', 'snapshotSha256', 'requestKey'])
      const run = await this.store.find(scope, id(body.draftId))
      const key = id(body.requestKey)
      if (run.snapshotSha256 !== body.snapshotSha256) stale()
      if (!run.requestKey) requireExecution()
      await this.sources.authorize(run, !run.requestKey)
      const accepted = await this.store.submit(run, key)
      if (accepted.state === 'queued') this.worker.wake()
      return { run: view(accepted) }
    })
  }
  @Get()
  list(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'list', async (scope) => {
      const rows = await this.store.list(scope, id(fields(req.query, ['canvasId']).canvasId))
      const runs = []
      for (const row of rows) {
        try {
          await this.sources.authorize(row, false)
          runs.push(view(row))
        } catch (error) {
          if (!(error instanceof AccessError && error.status === 403)) throw error
        }
      }
      return { runs }
    })
  }
  private async read(scope: Scope, req: FastifyRequest) {
    const run = await this.store.find(scope, id(routeParam(req, 'runId')))
    await this.sources.authorize(run, false)
    return run
  }
  @Get(':runId')
  get(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'read', async (scope) => ({ run: view(await this.read(scope, req)) }))
  }
  @Post(':runId/cancel')
  cancel(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'cancel', async (scope) => {
      const revision = positive(fields(req.body, ['revision']).revision)
      const run = await this.store.cancel(await this.read(scope, req), revision)
      if (run.state === 'cancel_requested') this.worker.cancel(run.id)
      return { run: view(run) }
    })
  }
  @Post(':runId/transfer')
  transfer(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.handle(req, res, 'transfer', async (scope) => {
      fields(req.body, [])
      return this.publisher.transfer(await this.read(scope, req))
    })
  }
}
