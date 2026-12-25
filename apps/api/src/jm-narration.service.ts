import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmLibraryRoute, type JmProjectRoute } from './jm-access.js'
import { JmError } from './jm/errors.js'
import { issueTaskReadGrant as issueTaskReadGrantOp } from './jm/media.ops.js'
import {
  checkGenerationReady,
  listJmModels,
  resolveTaskModel,
  type ResolvedTaskModel,
} from './jm/model.ops.js'
import {
  activeLibrary,
  requireMediaRole,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './jm/ops-shared.js'
import { calibrateTaskPace } from './jm/pace.ops.js'
import {
  assertVersion,
  baseUpdateInput,
  createTiming,
  selectionForUpdate,
  tourUpdateInput,
  updateTimingFields,
  withRefreshedPrompts,
} from './jm/narration-plan-fields.js'
import { parseManualSegmentsBody, parseVersionBody } from './jm/planning-policy.js'
import { parseJm, parseReadGrantBody } from './jm/policy.js'
import { deleteTaskRoute, listTaskTrashRoute, purgeTaskRoute, restoreTaskRoute } from './jm/recycle.routes.js'
import {
  JM_TOUR_LOCKED_MESSAGE,
  buildTourTaskUpdate,
  prepareTourCreate,
  taskLocked,
} from './jm/tour-task.ops.js'
import {
  JM_CALIBRATE_LOCKED_MESSAGE,
  JM_LOCKED_MESSAGE,
  manualSegmentsUpdate,
  replanStoredTask,
} from './jm/segmentation.ops.js'
import {
  parseApplyLibraryBody,
  parseCreateTaskBody,
  parseGenerateTaskBody,
  parseUpdateTaskBody,
} from './jm/task-policy.js'
import type { UpdateTaskInput } from './jm/task-policy.js'
import {
  applyDefaultLibrary,
  applyLibraryCore,
  createTaskRecord,
  listTaskSummaries,
  readTaskRecord,
  updateTaskRecord,
} from './jm/task.ops.js'
import { requireSegmentReviewReady } from './jm/segment-review.ops.js'
import type { JmTaskRecord } from './jm/types.js'
import { paceMeasurementView, taskView } from './jm/views.js'

function updateLockedMessage(task: JmTaskRecord): string {
  return task.kind === 'tour' ? JM_TOUR_LOCKED_MESSAGE : JM_LOCKED_MESSAGE
}

function updatedTaskStyle(input: UpdateTaskInput) {
  return {
    ...(input.shootingMode === undefined ? {} : { shootingMode: input.shootingMode }),
    ...(input.wardrobe === undefined ? {} : { wardrobe: input.wardrobe }),
  }
}

function tourPatch(tour: Awaited<ReturnType<typeof buildTourTaskUpdate>> | null) {
  if (tour === null) return {}
  return { tourSettings: tour.tourSettings, ...(tour.tour === undefined ? {} : { tour: tour.tour }) }
}

async function updatedTaskInput(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskInput,
  selection: ResolvedTaskModel,
) {
  const timing = updateTimingFields(task, input)
  const tour =
    task.kind === 'tour'
      ? await buildTourTaskUpdate(
          deps,
          context,
          {
            ...task,
            shootingMode: input.shootingMode ?? task.shootingMode,
            wardrobe: input.wardrobe ?? task.wardrobe,
            scene: input.scene,
          },
          tourUpdateInput(input, timing, task),
        )
      : null
  const segments = tour?.segments ?? timing.segments
  return {
    ...baseUpdateInput(task, input.expectedVersion),
    ...timing,
    ...(segments === undefined ? {} : { segments }),
    name: input.name,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    ...updatedTaskStyle(input),
    ...selection,
    ...tourPatch(tour),
  }
}

@Injectable()
export class JmNarrationService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async listModels(route: JmLibraryRoute): Promise<AccessResult> {
    return this.access.withLibraryScope(route, 'list_jm_models', false, async (context, deps) => {
      const result = await listJmModels(deps, context)
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async createTask(route: JmProjectRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateTaskBody(body))
      const selection = await resolveTaskModel(deps, context, {
        modelProfileKey: input.modelProfileKey,
        modelParameters: input.modelParameters,
      })
      const timing = createTiming(input)
      const tour = prepareTourCreate({
        kind: input.kind,
        script: input.script,
        speed: input.speed,
        ...(input.tourSettingsRaw === undefined ? {} : { tourSettingsRaw: input.tourSettingsRaw }),
        segments: timing.segments,
      })
      const created = await createTaskRecord(deps, context, {
        ...input,
        ...timing,
        ...selection,
        segments: tour.segments,
        tourSettings: tour.tourSettings,
      })
      const outcome = await applyDefaultLibrary(deps, context, created)
      this.access.audit(action, context, {
        taskId: outcome.task.id,
        appliedDefault: outcome.applied,
        modelProfileKey: outcome.task.modelProfileKey,
      })
      return { status: 201, body: { status: 'ok', task: taskView(outcome.task, outcome.media) } }
    })
  }

  async listTasks(route: JmProjectRoute): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'list_jm_tasks', false, async (context, deps) => {
      const tasks = await listTaskSummaries(deps, context)
      return { status: 200, body: { status: 'ok', tasks } }
    })
  }
  listTaskTrash(route: JmProjectRoute): Promise<AccessResult> {
    return listTaskTrashRoute(this.access, route)
  }
  deleteTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return deleteTaskRoute(this.access, route, taskId, body)
  }
  restoreTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return restoreTaskRoute(this.access, route, taskId, body)
  }
  purgeTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return purgeTaskRoute(this.access, route, taskId, body)
  }
  async getTask(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_task', false, async (context, deps) => {
      const result = await readTaskRecord(deps, context, taskId)
      return { status: 200, body: { status: 'ok', task: taskView(result.task, result.media) } }
    })
  }
  async updateTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'update_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseUpdateTaskBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertVersion(task, input.expectedVersion)
      if (taskLocked(task)) throw new JmError('JM_TASK_LOCKED', updateLockedMessage(task))
      const selection = await selectionForUpdate(deps, context, task, input)
      const result = await updateTaskRecord(
        deps,
        context,
        task,
        await updatedTaskInput(deps, context, task, input, selection),
      )
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        modelProfileKey: result.task.modelProfileKey,
      })
      return { status: 200, body: { status: 'ok', task: taskView(result.task, result.media) } }
    })
  }
  async planTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'plan_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseVersionBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertVersion(task, input.expectedVersion)
      if (taskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_LOCKED_MESSAGE)
      const planned = replanStoredTask(task)
      const tour =
        task.kind === 'tour'
          ? await buildTourTaskUpdate(deps, context, task, {
              mode: 'plan',
              source: 'replan',
              kind: 'replan',
              nextScript: task.script,
              nextSpeed: task.speed,
              proposedSegments: planned.segments,
              segmentsProvided: true,
              hasTourSettings: false,
            })
          : null
      const segments =
        tour === null ? withRefreshedPrompts(task, task.segments, planned.segments) : tour.segments
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        segments,
        timing: planned.timing,
        ...(tour === null ? {} : { tourSettings: tour.tourSettings }),
        ...(tour?.tour === undefined ? {} : { tour: tour.tour }),
      })
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        segments: result.task.segments.length,
      })
      return { status: 200, body: { status: 'ok', task: taskView(result.task, result.media) } }
    })
  }
  async saveSegments(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'save_jm_segments'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseManualSegmentsBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertVersion(task, input.expectedVersion)
      if (taskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_LOCKED_MESSAGE)
      const outcome = manualSegmentsUpdate(task, input.segments)
      if (!outcome.changed) {
        return {
          status: 200,
          body: { status: 'ok', task: taskView(task, await deps.store.taskMediaFor(task.id, context.scope)) },
        }
      }
      const tour =
        task.kind === 'tour'
          ? await buildTourTaskUpdate(deps, context, task, {
              mode: 'segments',
              source: 'save_segments',
              kind: 'save_segments',
              nextScript: outcome.script,
              nextSpeed: task.speed,
              proposedSegments: outcome.segments,
              segmentsProvided: true,
              hasTourSettings: false,
            })
          : null
      const segments =
        tour === null ? withRefreshedPrompts(task, task.segments, outcome.segments) : tour.segments
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        script: outcome.script,
        segments,
        timing: outcome.timing,
        ...(tour === null ? {} : { tourSettings: tour.tourSettings }),
        ...(tour?.tour === undefined ? {} : { tour: tour.tour }),
      })
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        segments: result.task.segments.length,
      })
      return { status: 200, body: { status: 'ok', task: taskView(result.task, result.media) } }
    })
  }

  async calibratePace(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'calibrate_jm_pace'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseVersionBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertVersion(task, input.expectedVersion)
      if (taskLocked(task)) {
        throw new JmError('JM_TASK_LOCKED', JM_CALIBRATE_LOCKED_MESSAGE)
      }
      const result = await calibrateTaskPace(deps, context, task)
      this.access.audit(action, context, {
        taskId: result.task.id,
        version: result.task.version,
        analysisId: result.measurement.analysisId,
        speed: result.profile.speed,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          task: taskView(result.task, result.media),
          pace_profile: result.profile,
          pace_analysis: result.analysis,
          measurement: paceMeasurementView(result.measurement),
        },
      }
    })
  }

  async listPaceMeasurements(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    const action = 'list_jm_pace_measurements'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const task = await requireTask(deps.store, taskId, context.scope)
      const records = await deps.store.paceMeasurementsFor(task.id, context.scope)
      return {
        status: 200,
        body: { status: 'ok', measurements: records.map(paceMeasurementView) },
      }
    })
  }

  async applyLibrary(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'apply_jm_library'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const libraryId = parseJm(parseApplyLibraryBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      if (taskLocked(task)) {
        throw new JmError(
          'JM_TASK_LOCKED',
          task.kind === 'tour'
            ? JM_TOUR_LOCKED_MESSAGE
            : '已有生成结果，请先点击“在当前任务重新制作”，再更换人物',
        )
      }
      const library = await activeLibrary(deps.store, libraryId, context.scope)
      const result = await applyLibraryCore(deps, context, task, library)
      this.access.audit(action, context, { taskId: result.task.id, libraryId: library.id })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(result.task, result.media) },
      }
    })
  }

  async generateTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'generate_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseGenerateTaskBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      if (task.version !== input.expectedVersion) {
        throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
      }
      const media = await deps.store.taskMediaFor(task.id, context.scope)
      const { model } = await checkGenerationReady(deps, context, task, media)
      const segments = await requireSegmentReviewReady(deps, context, task)
      this.access.audit(action, context, {
        segmentReady: segments.ready,
        taskId: task.id,
        version: task.version,
        modelProfileKey: model.profileKey,
        modelConfigVersion: model.configVersion,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          ready: true,
          task: taskView(task, media),
          model,
          message: '生成前检查通过；实际分段提交由 JM-010 接入',
        },
      }
    })
  }

  async issueTaskReadGrant(
    route: JmProjectRoute,
    taskId: string,
    role: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_task_media_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const mediaRole = requireMediaRole(role)
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueTaskReadGrantOp(deps, context, taskId, mediaRole, purpose)
      this.access.audit(action, context, { taskId, role: mediaRole, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
