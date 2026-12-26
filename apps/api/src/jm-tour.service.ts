import { Inject, Injectable } from '@nestjs/common'
import type { JmTourRoute } from './jm-route.js'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { JmError } from './jm/errors.js'
import { tourCatalog } from './jm/tour/catalog.ts'
import { optimizePendingTour } from './jm/tour/optimize.ts'
import { summarizeTourSegments } from './jm/tour/summary.ts'
import { parseVersionBody } from './jm/planning-policy.ts'
import { parseJm } from './jm/policy.ts'
import { mergeTourSettings, normalizeTourSettings } from './jm/tour/settings.ts'
import type { TourSettings } from './jm/tour/types.ts'
import { parseSaveTourBody } from './jm/tour-policy.ts'
import { baseUpdateInput } from './jm/narration-plan-fields.js'
import {
  JM_TOUR_LOCKED_MESSAGE,
  latestTourRouteVersion,
  prepareTourSegments,
  taskLocked,
  tourUpdateDescriptor,
} from './jm/tour-task.ops.ts'
import { readTaskRecord, updateTaskRecord } from './jm/task.ops.ts'
import { requireTask, type JmOperationDeps, type JmProjectContext } from './jm/ops-shared.ts'
import { taskView } from './jm/views.ts'
import { tourDetailView, tourHistoryView, type JmTourDetailView } from './jm-tour-views.ts'
import type { JmTaskRecord } from './jm/types.ts'

function assertVersion(task: JmTaskRecord, expectedVersion: number): void {
  if (task.version !== expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
}

function assertTour(task: JmTaskRecord): void {
  if (task.kind !== 'tour') {
    throw new JmError('JM_TOUR_NOT_ENABLED', '此功能用于场景带看模式')
  }
}

function settingsOf(task: JmTaskRecord): TourSettings {
  return task.tourSettings ?? normalizeTourSettings(undefined)
}

async function detailFor(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  summaryHistory: boolean,
): Promise<JmTourDetailView> {
  const [versions, operations] = await Promise.all([
    deps.store.tourRouteVersionsFor(task.id, context.scope),
    deps.store.tourOperationsFor(task.id, context.scope),
  ])
  const settings = task.tourSettings ?? normalizeTourSettings(undefined)
  return tourDetailView(
    task,
    versions,
    operations,
    summarizeTourSegments(task.segments, settings),
    summaryHistory,
  )
}

@Injectable()
export class JmTourService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async catalog(route: JmProjectRoute): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_tour_catalog', false, async () => ({
      status: 200,
      body: { status: 'ok', catalog: tourCatalog() },
    }))
  }

  async readTour(route: JmTourRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_tour', false, async (context, deps) => {
      const result = await readTaskRecord(deps, context, taskId)
      const tour = await detailFor(deps, context, result.task, route.summaryHistory)
      return {
        status: 200,
        body: { status: 'ok', task: taskView(result.task, result.media), tour },
      }
    })
  }

  async readHistory(route: JmTourRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_tour_history', false, async (context, deps) => {
      const task = await requireTask(deps.store, taskId, context.scope)
      const [versions, operations] = await Promise.all([
        deps.store.tourRouteVersionsFor(task.id, context.scope),
        deps.store.tourOperationsFor(task.id, context.scope),
      ])
      return {
        status: 200,
        body: {
          status: 'ok',
          task_id: task.id,
          enabled: task.kind === 'tour',
          route_version: versions[0]?.routeVersion ?? 0,
          ...tourHistoryView(versions, operations, route.summaryHistory),
        },
      }
    })
  }

  async savePlan(route: JmTourRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'save_jm_tour_plan'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseSaveTourBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertTour(task)
      assertVersion(task, input.expectedVersion)
      if (taskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_TOUR_LOCKED_MESSAGE)
      const previousSettings = settingsOf(task)
      const nextSettings = input.hasSettings
        ? mergeTourSettings(previousSettings, input.tourSettings)
        : previousSettings
      const nextSegments = prepareTourSegments({
        task,
        previousSettings,
        nextSettings,
        nextScript: task.script,
        nextSpeed: task.speed,
        segments: task.segments,
        segmentsChanged: false,
        source: 'save_plan',
        plan: input.plan,
      })
      const previous = await latestTourRouteVersion(deps, context, task.id)
      const tour = tourUpdateDescriptor({
        task,
        nextSettings,
        nextScript: task.script,
        nextSegments,
        source: 'save_plan',
        kind: 'save_plan',
        previous,
        userId: context.userId,
      })
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        segments: nextSegments,
        tourSettings: nextSettings,
        tour,
      })
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        updatedSegments: tour.updatedSegments,
        unchangedSegments: tour.unchangedSegments,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          task: taskView(result.task, result.media),
          updated_segments: tour.updatedSegments,
          unchanged_segments: tour.unchangedSegments,
          tour: await detailFor(deps, context, result.task, route.summaryHistory),
        },
      }
    })
  }

  async optimizePending(route: JmTourRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'optimize_jm_tour_pending'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseVersionBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertTour(task)
      assertVersion(task, input.expectedVersion)
      const settings = settingsOf(task)
      const outcome = optimizePendingTour({
        kind: task.kind,
        script: task.script,
        speed: task.speed,
        spent: task.spent,
        settings,
        segments: task.segments,
      })
      const previous = await latestTourRouteVersion(deps, context, task.id)
      const tour = tourUpdateDescriptor({
        task,
        nextSettings: settings,
        nextScript: task.script,
        nextSegments: outcome.segments,
        source: 'optimize_pending',
        kind: 'optimize_pending',
        previous,
        userId: context.userId,
        summary: { pacing: outcome.pacing },
      })
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        segments: outcome.segments,
        tour,
      })
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        updatedSegments: outcome.updatedSegments,
        unchangedSegments: outcome.unchangedSegments,
        spent: outcome.spent,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          task: taskView(result.task, result.media),
          updated_segments: outcome.updatedSegments,
          unchanged_segments: outcome.unchangedSegments,
          pacing: outcome.pacing,
          tour: await detailFor(deps, context, result.task, route.summaryHistory),
        },
      }
    })
  }
}
