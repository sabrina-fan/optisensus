import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { flowSnapshotOf, editedRecord } from './edit-approval-http-helpers.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalRenderService } from './edit-approval-render.service.js'
import { digestOf } from './edit-approval/digest.js'
import { EditApprovalError } from './edit-approval/errors.js'
import { lockScreenshotSnapshot } from './edit-approval/index.js'
import { resumePlanFor } from './edit-approval/pause.js'
import { runResumePlan } from './edit-approval-pause-steps.js'
import type { PauseBody, ResumeBody } from './edit-approval/input.js'
import type {
  CheckpointSelection,
  EditApprovalCheckpointRecord,
  EditApprovalEventDraft,
  EditApprovalFlowRecord,
  EditApprovalStage,
  EditFlowSnapshot,
  RenderArtifact,
  ResumeSummary,
} from './edit-approval/types.js'
import type { EditApprovalStore } from './edit-approval-store.js'
import { ProjectHistoryArchiveService } from './project-history-archive.service.js'

export type PauseOutcome = {
  record: EditApprovalFlowRecord
  checkpoint: EditApprovalCheckpointRecord
  created: boolean
}

export type ResumeOutcome = {
  record: EditApprovalFlowRecord
  resume: ResumeSummary
  checkpoint: EditApprovalCheckpointRecord
}

function versionMismatch(): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_VERSION_MISMATCH', '版本已更新，请查看左边的最新结果后再确认。')
}

function staleCheckpoint(): EditApprovalError {
  return new EditApprovalError(
    'EDIT_APPROVAL_CHECKPOINT_STALE',
    '暂停检查点已失效，请重新暂停保存最新检查点。',
  )
}

function selectionFromSnapshot(state: EditFlowSnapshot['state']): CheckpointSelection | null {
  const snapshot = state.screenshotSnapshot
  if (!snapshot) return null
  if (snapshot.layout) return { slot: snapshot.layout.slot }
  if (snapshot.frames.length > 0) {
    const frameIndices = snapshot.frames.map((frame) => frame.index).sort((a, b) => a - b)
    return { frameIndices }
  }
  return null
}

function sameSelection(left: CheckpointSelection | null, right: CheckpointSelection | null): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

function hasExplicitSelection(body: PauseBody): boolean {
  return body.slot !== null || body.frameIndices !== null
}

function selectionForPause(
  flow: EditFlowSnapshot,
  body: PauseBody,
  actorUserId: string,
  now: string,
): CheckpointSelection | null {
  if (flow.stage !== 'screenshots') return selectionFromSnapshot(flow.state)
  if (body.targetStage === 'screenshots' && !hasExplicitSelection(body)) return null
  const snapshot = lockScreenshotSnapshot(
    flow,
    {
      version: body.version,
      ...(body.slot === null ? {} : { slot: body.slot }),
      ...(body.frameIndices === null ? {} : { frameIndices: body.frameIndices }),
    },
    actorUserId,
    now,
  )
  return selectionFromSnapshot({ ...flow.state, screenshotSnapshot: snapshot })
}

function checkpointMatchesFlow(checkpoint: EditApprovalCheckpointRecord, flow: EditFlowSnapshot): boolean {
  return (
    checkpoint.flowVersion === flow.version &&
    checkpoint.stage === flow.stage &&
    checkpoint.stateDigest === digestOf(flow.state)
  )
}

type ResumeExecution = {
  record: EditApprovalFlowRecord
  events: EditApprovalEventDraft[]
  currentFlow: EditFlowSnapshot
  finalArtifact: RenderArtifact | null
  renderedCount: number
  performedSteps: EditApprovalStage[]
}

function isConsumedRepeat(
  checkpoint: EditApprovalCheckpointRecord,
  flow: EditFlowSnapshot,
  version: number,
): boolean {
  return (
    checkpoint.status === 'consumed' &&
    checkpoint.consumedFlowVersion === flow.version &&
    (version === flow.version || version === checkpoint.flowVersion)
  )
}

function assertResumeStart(
  checkpoint: EditApprovalCheckpointRecord,
  flow: EditFlowSnapshot,
  version: number,
): void {
  if (version !== flow.version) throw versionMismatch()
  if (checkpoint.status === 'consumed') throw staleCheckpoint()
  if (checkpoint.status !== 'active') throw staleCheckpoint()
  resumePlanFor(flow.stage, checkpoint.targetStage)
  if (!checkpointMatchesFlow(checkpoint, flow)) throw staleCheckpoint()
}

@Injectable()
export class EditApprovalPauseService {
  private readonly inFlight = new Map<string, Promise<ResumeOutcome>>()

  constructor(
    @Inject(EditApprovalContextService) private readonly context: EditApprovalContextService,
    @Inject(EditApprovalRenderService) private readonly render: EditApprovalRenderService,
    @Inject(ProjectHistoryArchiveService) private readonly archive: ProjectHistoryArchiveService,
  ) {}

  private executionKey(scope: EditApprovalHttpScope, flowId: string, checkpointId: string): string {
    return `${scope.workspaceId}:${scope.ownerNamespace}:${scope.workbench}:${scope.projectId}:${flowId}:${checkpointId}`
  }

  async pause(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: PauseBody,
  ): Promise<PauseOutcome> {
    const flow = flowSnapshotOf(record)
    if (body.version !== flow.version) throw versionMismatch()
    if (flow.state.binding.original && body.targetStage !== flow.stage) {
      throw new EditApprovalError('EDIT_APPROVAL_TARGET_INVALID', '原片工程须逐阶段确认，暂停不能自动批准')
    }
    resumePlanFor(flow.stage, body.targetStage)
    const now = new Date().toISOString()
    const selection = selectionForPause(flow, body, scope.userId, now)
    const stateDigest = digestOf(flow.state)
    const store = await this.context.store()
    const active = await store.findActiveCheckpoint({ ...record.scope }, record.id)
    if (active) {
      if (!checkpointMatchesFlow(active, flow)) throw staleCheckpoint()
      if (active.targetStage === body.targetStage && sameSelection(active.selection, selection)) {
        return { record, checkpoint: active, created: false }
      }
      const updated = await store.updateActiveCheckpoint({
        scope: record.scope,
        id: active.id,
        targetStage: body.targetStage,
        selection,
        stateDigest,
        updatedAt: now,
      })
      if (!updated) throw staleCheckpoint()
      return { record, checkpoint: updated, created: false }
    }
    const checkpoint: EditApprovalCheckpointRecord = {
      id: `edc_${randomUUID()}`,
      scope: record.scope,
      flowId: record.id,
      flowVersion: flow.version,
      stage: flow.stage,
      targetStage: body.targetStage,
      selection,
      stateDigest,
      status: 'active',
      createdByUserId: scope.userId,
      createdAt: now,
      consumedByUserId: null,
      consumedAt: null,
      consumedFlowVersion: null,
      resumeCount: 0,
      updatedAt: now,
    }
    const created = await store.createCheckpoint(checkpoint)
    return { record, checkpoint: created, created: true }
  }

  private async resolveCheckpoint(
    store: EditApprovalStore,
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: ResumeBody,
  ): Promise<EditApprovalCheckpointRecord> {
    if (body.checkpointId) {
      const found = await store.findCheckpoint(record.scope, record.id, body.checkpointId)
      if (!found) {
        throw new EditApprovalError('EDIT_APPROVAL_CHECKPOINT_NOT_FOUND', '暂停检查点不存在或无权访问。')
      }
      return found
    }
    const active = await store.findActiveCheckpoint(record.scope, record.id)
    if (active) return active
    const consumed = await store.findLatestConsumedCheckpoint(record.scope, record.id)
    if (consumed) return consumed
    throw new EditApprovalError('EDIT_APPROVAL_CHECKPOINT_NOT_FOUND', '暂停检查点不存在或无权访问。')
  }

  private idempotentOutcome(
    record: EditApprovalFlowRecord,
    checkpoint: EditApprovalCheckpointRecord,
    flowVersion: number,
  ): ResumeOutcome {
    return {
      record,
      checkpoint,
      resume: {
        checkpointId: checkpoint.id,
        targetStage: checkpoint.targetStage,
        performedSteps: [],
        idempotent: true,
        renderedCount: 0,
        flowVersion,
      },
    }
  }

  async resume(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: ResumeBody,
  ): Promise<ResumeOutcome> {
    const flow = flowSnapshotOf(record)
    const store = await this.context.store()
    const checkpoint = await this.resolveCheckpoint(store, scope, record, body)
    if (isConsumedRepeat(checkpoint, flow, body.version)) {
      return this.idempotentOutcome(record, checkpoint, flow.version)
    }
    assertResumeStart(checkpoint, flow, body.version)
    const key = this.executionKey(scope, record.id, checkpoint.id)
    const pending = this.inFlight.get(key)
    if (pending) {
      const outcome = await pending
      return {
        ...outcome,
        resume: {
          ...outcome.resume,
          performedSteps: [],
          idempotent: true,
          renderedCount: 0,
        },
      }
    }
    const running = this.executeActiveResume(scope, record, checkpoint)
    this.inFlight.set(key, running)
    try {
      return await running
    } finally {
      if (this.inFlight.get(key) === running) this.inFlight.delete(key)
    }
  }

  private async persistExecution(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    checkpoint: EditApprovalCheckpointRecord,
    execution: ResumeExecution,
    now: string,
  ): Promise<ResumeOutcome> {
    const nextRecord = editedRecord(record, { flow: execution.currentFlow }, scope.userId, now)
    const store = await this.context.store()
    const saved = await store.resumeFlow({
      scope: record.scope,
      expectedVersion: record.version,
      record: nextRecord,
      events: execution.events,
      checkpoint: {
        id: checkpoint.id,
        consumedByUserId: scope.userId,
        consumedAt: now,
        updatedAt: now,
      },
    })
    if (saved.kind === 'stale') throw versionMismatch()
    if (saved.kind === 'checkpoint_conflict') throw staleCheckpoint()
    if (saved.kind === 'not_found') {
      throw new EditApprovalError('EDIT_APPROVAL_NOT_FOUND', '审批流程不存在或无权访问')
    }
    if (saved.record.stage === 'final' && execution.finalArtifact) {
      await this.archive.archiveFinal({
        scope: record.scope,
        record: saved.record,
        artifact: execution.finalArtifact,
        archivedAt: now,
      })
    }
    return {
      record: saved.record,
      checkpoint,
      resume: {
        checkpointId: checkpoint.id,
        targetStage: checkpoint.targetStage,
        performedSteps: [...execution.performedSteps],
        idempotent: false,
        renderedCount: execution.renderedCount,
        flowVersion: saved.record.version,
      },
    }
  }

  private async executeActiveResume(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    checkpoint: EditApprovalCheckpointRecord,
  ): Promise<ResumeOutcome> {
    const flow = flowSnapshotOf(record)
    const now = new Date().toISOString()
    const plan = resumePlanFor(flow.stage, checkpoint.targetStage)
    const ran = await runResumePlan({ render: this.render, scope, flow, checkpoint, plan, now })
    const execution: ResumeExecution = {
      record,
      events: ran.events,
      currentFlow: ran.currentFlow,
      finalArtifact: ran.finalArtifact,
      renderedCount: ran.renderedCount,
      performedSteps: [...plan],
    }
    return this.persistExecution(scope, record, checkpoint, execution, now)
  }
}
