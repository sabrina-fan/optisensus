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
import { parseManualSegmentsBody, parseVersionBody } from './jm/planning-policy.js'
import { parseJm, parseReadGrantBody } from './jm/policy.js'
import { isTaskLocked } from './jm/segments.js'
import {
  JM_CALIBRATE_LOCKED_MESSAGE,
  JM_LOCKED_MESSAGE,
  manualSegmentsUpdate,
  planTaskSegments,
  prepareExtendedUpdate,
  replanStoredTask,
} from './jm/segmentation.ops.js'
import {
  parseApplyLibraryBody,
  parseCreateTaskBody,
  parseGenerateTaskBody,
  parseUpdateTaskBody,
  type CreateTaskInput,
  type UpdateTaskInput,
} from './jm/task-policy.js'
import {
  applyDefaultLibrary,
  applyLibraryCore,
  createTaskRecord,
  listTaskSummaries,
  readTaskRecord,
  updateTaskRecord,
} from './jm/task.ops.js'
import { requireSegmentReviewReady } from './jm/segment-review.ops.js'
import { paceMeasurementView, taskView } from './jm/views.js'
import type { JmDurationSource, JmTaskRecord, JmTiming } from './jm/types.js'

function assertVersion(task: JmTaskRecord, expectedVersion: number): void {
  if (task.version !== expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
}

function createTiming(input: CreateTaskInput): {
  segments: CreateTaskInput['segments']
  timing: JmTiming | null
  durationSource: JmDurationSource
  expectedSeconds: number | null
} {
  const durationSource = input.durationSource ?? 'auto'
  const expectedSeconds = input.expectedSeconds ?? null
  const timingProvided = input.durationSource !== undefined || input.expectedSeconds !== undefined
  if (!timingProvided || input.script.trim().length === 0) {
    return { segments: input.segments, timing: null, durationSource, expectedSeconds }
  }
  const planned = planTaskSegments({
    script: input.script,
    speed: input.speed,
    durationSource,
    expectedSeconds,
    previous: [],
  })
  return { segments: planned.segments, timing: planned.timing, durationSource, expectedSeconds }
}

function updateTimingFields(
  task: JmTaskRecord,
  input: UpdateTaskInput,
): {
  script: string
  segments?: JmTaskRecord['segments']
  durationSource?: JmTaskRecord['durationSource']
  expectedSeconds?: number | null
  timing?: JmTiming | null
} {
  const extended =
    input.durationSource !== undefined || input.expectedSeconds !== undefined || input.segments !== undefined
  if (!extended) return { script: input.script }
  const prepared = prepareExtendedUpdate(task, {
    script: input.script,
    speed: input.speed,
    ...(input.durationSource === undefined ? {} : { durationSource: input.durationSource }),
    ...(input.expectedSeconds === undefined ? {} : { expectedSeconds: input.expectedSeconds }),
    ...(input.segments === undefined ? {} : { segments: input.segments }),
  })
  return {
    script: prepared.script,
    segments: prepared.segments,
    durationSource: prepared.durationSource,
    expectedSeconds: prepared.expectedSeconds,
    timing: prepared.timing,
  }
}

function baseUpdateInput(task: JmTaskRecord, expectedVersion: number) {
  return {
    expectedVersion,
    name: task.name,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
  }
}

async function selectionForUpdate(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskInput,
): Promise<ResolvedTaskModel> {
  const hasKey = input.modelProfileKey !== undefined
  const hasParameters = input.modelParameters !== undefined
  if (!hasKey && !hasParameters) {
    return {
      modelProfileKey: task.modelProfileKey,
      modelConfigVersion: task.modelConfigVersion,
      modelParameters: task.modelParameters,
    }
  }
  const modelProfileKey = hasKey ? (input.modelProfileKey ?? null) : task.modelProfileKey
  const parameters =
    input.modelParameters ?? (hasKey && modelProfileKey !== task.modelProfileKey ? {} : task.modelParameters)
  return resolveTaskModel(deps, context, { modelProfileKey, modelParameters: parameters }, task)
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
      const created = await createTaskRecord(deps, context, {
        ...input,
        ...timing,
        ...selection,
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

  async getTask(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_task', false, async (context, deps) => {
      const result = await readTaskRecord(deps, context, taskId)
      return {
        status: 200,
        body: { status: 'ok', task: taskView(result.task, result.media) },
      }
    })
  }

  async updateTask(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'update_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseUpdateTaskBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      assertVersion(task, input.expectedVersion)
      if (isTaskLocked(task)) {
        throw new JmError('JM_TASK_LOCKED', '已有生成结果，请先点击“在当前任务重新制作”，再更换人物')
      }
      const selection = await selectionForUpdate(deps, context, task, input)
      const timing = updateTimingFields(task, input)
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        ...timing,
        name: input.name,
        scene: input.scene,
        speed: input.speed,
        budget: input.budget,
        ...selection,
      })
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
      if (isTaskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_LOCKED_MESSAGE)
      const planned = replanStoredTask(task)
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        segments: planned.segments,
        timing: planned.timing,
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
      if (isTaskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_LOCKED_MESSAGE)
      const outcome = manualSegmentsUpdate(task, input.segments)
      if (!outcome.changed) {
        const media = await deps.store.taskMediaFor(task.id, context.scope)
        return { status: 200, body: { status: 'ok', task: taskView(task, media) } }
      }
      const result = await updateTaskRecord(deps, context, task, {
        ...baseUpdateInput(task, input.expectedVersion),
        script: outcome.script,
        segments: outcome.segments,
        timing: outcome.timing,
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
      if (isTaskLocked(task)) throw new JmError('JM_TASK_LOCKED', JM_CALIBRATE_LOCKED_MESSAGE)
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
      if (isTaskLocked(task)) {
        throw new JmError('JM_TASK_LOCKED', '已有生成结果，请先点击“在当前任务重新制作”，再更换人物')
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
