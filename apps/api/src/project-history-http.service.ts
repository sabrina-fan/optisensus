import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { ProjectHistoryContextService, type ProjectHistoryRoute } from './project-history-context.service.js'
import {
  readHistoryText,
  readHistoryAccess,
  createHistoryAccess,
  detailHistory,
  listHistory,
} from './project-history-http-read.js'
import { recycleHistory, restoreHistory } from './project-history-http-recycle.js'
import {
  createHistoryReference,
  purgeHistory,
  releaseHistoryReference,
} from './project-history-http-manage.js'
import type { HistoryHttpDeps } from './project-history-http-support.js'

@Injectable()
export class ProjectHistoryHttpService {
  private readonly deps: HistoryHttpDeps

  constructor(
    @Inject(ProjectHistoryContextService) context: ProjectHistoryContextService,
    @Inject(AnimationPlatformService) platform: AnimationPlatformService,
  ) {
    this.deps = { context, platform }
  }

  list(route: ProjectHistoryRoute, rawQuery: Record<string, unknown>): Promise<AccessResult> {
    return listHistory(this.deps, route, rawQuery)
  }

  text(route: ProjectHistoryRoute, id: string, version: string, part: unknown) {
    return readHistoryText(this.deps, route, id, version, part)
  }
  detail(route: ProjectHistoryRoute, historyId: string): Promise<AccessResult> {
    return detailHistory(this.deps, route, historyId)
  }

  createAccess(route: ProjectHistoryRoute, historyId: string, body: unknown): Promise<AccessResult> {
    return createHistoryAccess(this.deps, route, historyId, body)
  }

  access(route: ProjectHistoryRoute, grantId: string): Promise<AccessResult> {
    return readHistoryAccess(this.deps, route, grantId)
  }

  recycle(route: ProjectHistoryRoute, historyId: string, body: unknown): Promise<AccessResult> {
    return recycleHistory(this.deps, route, historyId, body)
  }

  restore(route: ProjectHistoryRoute, historyId: string, body: unknown): Promise<AccessResult> {
    return restoreHistory(this.deps, route, historyId, body)
  }

  createReference(route: ProjectHistoryRoute, historyId: string, body: unknown): Promise<AccessResult> {
    return createHistoryReference(this.deps, route, historyId, body)
  }

  releaseReference(
    route: ProjectHistoryRoute,
    historyId: string,
    referenceId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return releaseHistoryReference(this.deps, route, historyId, referenceId, body)
  }

  purge(route: ProjectHistoryRoute, body: unknown): Promise<AccessResult> {
    return purgeHistory(this.deps, route, body)
  }
}
