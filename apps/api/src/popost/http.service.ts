import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { PopostContextService } from './context.service.ts'
import type { PopostRoute } from './http-support.ts'
import { resolvePopostEngines } from './license.ts'
import { parseEmptyBody } from './policy.ts'
import { PopostProjectsService } from './projects.service.ts'
import { PopostRendersService } from './renders.service.ts'

@Injectable()
export class PopostHttpService {
  constructor(
    @Inject(PopostContextService) private readonly context: PopostContextService,
    @Inject(PopostProjectsService) private readonly projects: PopostProjectsService,
    @Inject(PopostRendersService) private readonly renders: PopostRendersService,
  ) {}

  engines(route: PopostRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_popost_engines', false, async () => ({
      status: 200,
      body: { status: 'ok', engines: resolvePopostEngines() },
    }))
  }

  listProjects(route: PopostRoute): Promise<AccessResult> {
    return this.context.run(route, 'list_popost_projects', false, async (scope) => this.projects.list(scope))
  }

  createProject(route: PopostRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_popost_project', true, async (scope) =>
      this.projects.create(scope, body),
    )
  }

  getProject(route: PopostRoute, popostId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_popost_project', false, async (scope) =>
      this.projects.detail(scope, popostId),
    )
  }

  updateProject(route: PopostRoute, popostId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'update_popost_project', true, async (scope) =>
      this.projects.update(scope, popostId, body),
    )
  }

  createPreview(route: PopostRoute, popostId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_popost_preview', true, async (scope) =>
      this.renders.create(scope, popostId, 'preview', body),
    )
  }

  createRender(route: PopostRoute, popostId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_popost_render', true, async (scope) =>
      this.renders.create(scope, popostId, 'render', body),
    )
  }

  listRenders(route: PopostRoute, popostId: string): Promise<AccessResult> {
    return this.context.run(route, 'list_popost_renders', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', renders: await this.renders.list(scope, popostId) },
    }))
  }

  getRender(route: PopostRoute, popostId: string, renderId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_popost_render', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', render: await this.renders.get(scope, popostId, renderId) },
    }))
  }

  retryRender(route: PopostRoute, popostId: string, renderId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'retry_popost_render', true, async (scope) => {
      parseEmptyBody(body)
      return {
        status: 200,
        body: { status: 'ok', render: await this.renders.retry(scope, popostId, renderId) },
      }
    })
  }

  downloadGrant(
    route: PopostRoute,
    popostId: string,
    renderId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.context.run(route, 'grant_popost_download', false, async (scope) => {
      parseEmptyBody(body)
      return this.renders.downloadGrant(scope, popostId, renderId)
    })
  }
}
