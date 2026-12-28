import { confirmedVersion } from './cy-task-removal.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalPauseService } from './edit-approval-pause.service.js'
import { EditApprovalRenderService } from './edit-approval-render.service.js'
import { ProjectHistoryArchiveService } from './project-history-archive.service.js'
import { flowSummaryView, flowDetailView } from './edit-approval-views.js'
import { assertFlowVersion } from './edit-approval/approvals.js'
import { EditApprovalError } from './edit-approval/errors.js'
import {
  completeScreenshotsApproval,
  completeSampleApproval,
  initialEditFlow,
  lockScreenshotSnapshot,
  prepareSampleApproval,
  rechooseCandidates,
  rejectStage,
  reviseFlow,
  revokeApprovals,
} from './edit-approval/index.js'
import {
  parseApprovalBody,
  parseCreateFlowBody,
  parsePauseBody,
  parseResumeBody,
  parseReviseBody,
  parseRevokeBody,
  parseVersionBody,
  type ApprovalBody,
} from './edit-approval/input.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import {
  type EditApprovalHttpScope,
  type EditApprovalRoute,
  editApprovalScopeOf,
} from './edit-approval-http-support.js'
import { flowSnapshotOf, loadFlow, persistResult } from './edit-approval-http-helpers.js'
import {
  approvalActionName,
  auditApprovalOutcome,
  createdFlowRecord,
  invalidApprovalInput,
  lockInputOf,
  type SavedOutcome,
} from './edit-approval-http-outcomes.js'
import { requestDigestOf } from './observability-records.js'

@Injectable()
export class EditApprovalHttpService {
  constructor(
    @Inject(EditApprovalContextService) private readonly context: EditApprovalContextService,
    @Inject(EditApprovalBindingService) private readonly binding: EditApprovalBindingService,
    @Inject(EditApprovalRenderService) private readonly render: EditApprovalRenderService,
    @Inject(EditApprovalPauseService) private readonly pauses: EditApprovalPauseService,
    @Inject(ProjectHistoryArchiveService) private readonly archive: ProjectHistoryArchiveService,
  ) {}

  remove(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'remove_edit_approval', true, async (scope) => {
      const version = confirmedVersion(body)
      if (version === null) throw invalidApprovalInput()
      const started = Date.now()
      await (await this.context.store()).remove(editApprovalScopeOf(scope), editId, version, scope.userId)
      await this.context.audit(scope, 'remove_edit_approval', {
        resourceType: 'edit_approval',
        resourceId: editId,
        resultSummary: { version },
        durationMs: Date.now() - started,
      })
      return { status: 200, body: { status: 'ok' } }
    })
  }

  private async detailBody(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
  ): Promise<Record<string, unknown>> {
    const store = await this.context.store()
    const events = await store.listEvents(editApprovalScopeOf(scope), record.id)
    const activeCheckpoint = await store.findActiveCheckpoint(record.scope, record.id)
    const playbacks = await this.render.playbacks(scope, flowSnapshotOf(record))
    return { status: 'ok', edit: flowDetailView(record, events, playbacks, activeCheckpoint) }
  }

  private async assertNotPaused(scope: EditApprovalHttpScope, record: EditApprovalFlowRecord): Promise<void> {
    const store = await this.context.store()
    await this.binding.authorizeOriginal(scope, record)
    const active = await store.findActiveCheckpoint(record.scope, record.id)
    if (active) {
      throw new EditApprovalError('EDIT_APPROVAL_PAUSED', '任务已暂停，请先继续执行，再提交新的确认或修改。')
    }
  }

  private async detailStatus(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    status = 200,
  ): Promise<AccessResult> {
    return { status, body: await this.detailBody(scope, record) }
  }

  options(route: EditApprovalRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_edit_approval_options', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', options: await this.binding.options(scope) },
    }))
  }

  list(route: EditApprovalRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_edit_approvals', false, async (scope) => {
      const store = await this.context.store()
      const records = await store.listFlows(editApprovalScopeOf(scope))
      return {
        status: 200,
        body: { status: 'ok', edits: records.map(flowSummaryView) },
      }
    })
  }

  detail(route: EditApprovalRoute, editId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_edit_approval', false, async (scope) => {
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      return this.detailStatus(scope, record)
    })
  }

  create(route: EditApprovalRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_edit_approval', true, async (scope) => {
      const started = Date.now()
      const parsed = parseCreateFlowBody(body)
      if (!parsed) throw invalidApprovalInput()
      const resolved = await this.binding.resolve(scope, parsed)
      if (parsed.original) await this.binding.bind(scope, parsed.original, resolved)
      const now = new Date().toISOString()
      const outcome = initialEditFlow(resolved, scope.userId, now)
      const record = createdFlowRecord(scope, resolved, outcome, now)
      const store = await this.context.store()
      const stored = await store.createFlow({ record, event: outcome.event })
      await this.context.audit(scope, 'create_edit_approval', {
        resourceType: 'edit_approval',
        resourceId: stored.record.id,
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          operation: 'create',
          editId: stored.record.id,
          stage: stored.record.stage,
          version: stored.record.version,
          animationSnapshotId: stored.record.animationSnapshotId,
          proposalId: stored.record.proposalId,
          proposalRevision: stored.record.proposalRevision,
          screenshotMode: stored.record.screenshotMode,
          candidateIds: outcome.flow.state.candidates.map((entry) => entry.id),
        },
      })
      return this.detailStatus(scope, stored.record, 201)
    })
  }

  private async approveScreenshots(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: ApprovalBody,
    now: string,
  ): Promise<SavedOutcome> {
    const flow = flowSnapshotOf(record)
    const snapshot = lockScreenshotSnapshot(flow, lockInputOf(body), scope.userId, now)
    const artifact = await this.render.renderArtifact(scope, flow, snapshot, 'sample', {
      userId: scope.userId,
    })
    const result = completeScreenshotsApproval(flow, snapshot, artifact, scope.userId, now)
    const store = await this.context.store()
    const saved = await this.render.saveWithOriginalHold(scope, flow, artifact, () =>
      persistResult(store, editApprovalScopeOf(scope), record, result, { actorUserId: scope.userId, now }),
    )
    return { record: saved, result, snapshot, artifact }
  }

  private async approveSample(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: ApprovalBody,
    now: string,
  ): Promise<SavedOutcome> {
    const flow = flowSnapshotOf(record)
    const approval = prepareSampleApproval(flow, { version: body.version }, scope.userId, now)
    const snapshot = flow.state.screenshotSnapshot
    if (!snapshot) throw invalidApprovalInput()
    const artifact = await this.render.renderArtifact(scope, flow, snapshot, 'final', {
      userId: scope.userId,
      approval: { approvalId: approval.id, approvedByUserId: scope.userId },
    })
    const result = completeSampleApproval(flow, approval, artifact, scope.userId, now)
    const store = await this.context.store()
    const saved = await this.render.saveWithOriginalHold(scope, flow, artifact, () =>
      persistResult(store, editApprovalScopeOf(scope), record, result, { actorUserId: scope.userId, now }),
    )
    await this.archive.archiveFinal({
      scope: editApprovalScopeOf(scope),
      record: saved,
      artifact,
      archivedAt: now,
    })
    return { record: saved, result, snapshot, artifact }
  }

  private async approveOutcome(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
    body: ApprovalBody,
  ): Promise<SavedOutcome> {
    const now = new Date().toISOString()
    if (body.decision === 'reject') {
      const flow = flowSnapshotOf(record)
      const result = rejectStage(
        flow,
        { version: body.version, stage: body.stage, reason: body.reason ?? '' },
        scope.userId,
        now,
      )
      const store = await this.context.store()
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      return { record: saved, result, snapshot: null, artifact: null }
    }
    return body.stage === 'screenshots'
      ? this.approveScreenshots(scope, record, body, now)
      : this.approveSample(scope, record, body, now)
  }

  approvals(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'approve_edit_stage', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parseApprovalBody(body)
      if (!parsed) throw invalidApprovalInput()
      await this.assertNotPaused(scope, record)
      const outcome = await this.approveOutcome(scope, record, parsed)
      const action = approvalActionName(parsed)
      await auditApprovalOutcome(this.context, scope, {
        action,
        body,
        started,
        outcome,
        extra: {
          decision: parsed.decision,
          approvedStage: parsed.stage,
          approvedVersion: parsed.version,
          ...(outcome.artifact ? { artifactKind: parsed.stage === 'sample' ? 'final' : 'sample' } : {}),
        },
      })
      return this.detailStatus(scope, outcome.record)
    })
  }

  rechoose(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'rechoose_edit_candidates', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parseVersionBody(body)
      if (!parsed) throw invalidApprovalInput()
      await this.assertNotPaused(scope, record)
      const now = new Date().toISOString()
      const result = rechooseCandidates(flowSnapshotOf(record), parsed, scope.userId, now)
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      await auditApprovalOutcome(this.context, scope, {
        action: 'rechoose_edit_candidates',
        body,
        started,
        outcome: { record: saved, result, snapshot: null, artifact: null },
        extra: { layoutRound: result.flow.state.layoutRound },
      })
      return this.detailStatus(scope, saved)
    })
  }

  revoke(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'revoke_edit_approval', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parseRevokeBody(body)
      if (!parsed) throw invalidApprovalInput()
      await this.assertNotPaused(scope, record)
      const now = new Date().toISOString()
      const result = revokeApprovals(flowSnapshotOf(record), parsed, scope.userId, now)
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      await auditApprovalOutcome(this.context, scope, {
        action: 'revoke_edit_approval',
        body,
        started,
        outcome: { record: saved, result, snapshot: null, artifact: null },
        extra: { reason: parsed.reason.trim() },
      })
      return this.detailStatus(scope, saved)
    })
  }

  revise(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'revise_edit_version', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parseReviseBody(body)
      if (!parsed) throw invalidApprovalInput()
      await this.assertNotPaused(scope, record)
      assertFlowVersion(record, parsed.version)
      const resolved = await this.binding.resolve(scope, {
        animationSnapshotId: parsed.animationSnapshotId ?? record.animationSnapshotId,
        proposalId: parsed.proposalId ?? record.proposalId,
      })
      if (parsed.original) await this.binding.bind(scope, parsed.original, resolved)
      const now = new Date().toISOString()
      const result = reviseFlow(
        flowSnapshotOf(record),
        { ...resolved, version: parsed.version },
        scope.userId,
        now,
      )
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      await auditApprovalOutcome(this.context, scope, {
        action: 'revise_edit_version',
        body,
        started,
        outcome: { record: saved, result, snapshot: null, artifact: null },
        extra: {
          animationSnapshotId: result.flow.state.binding.animationSnapshotId,
          proposalId: result.flow.state.binding.proposalId,
          proposalRevision: result.flow.state.binding.proposalRevision,
        },
      })
      return this.detailStatus(scope, saved)
    })
  }

  pause(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'pause_edit_approval', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parsePauseBody(body)
      if (!parsed) throw invalidApprovalInput()
      const outcome = await this.pauses.pause(scope, record, parsed)
      await this.context.audit(scope, 'pause_edit_approval', {
        resourceType: 'edit_approval',
        resourceId: record.id,
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          operation: 'pause',
          editId: record.id,
          stage: record.stage,
          version: record.version,
          checkpointId: outcome.checkpoint.id,
          targetStage: outcome.checkpoint.targetStage,
          selection: outcome.checkpoint.selection,
          idempotent: !outcome.created,
        },
      })
      return this.detailStatus(scope, outcome.record)
    })
  }

  resume(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.active(route, editId, 'resume_edit_approval', async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const parsed = parseResumeBody(body)
      if (!parsed) throw invalidApprovalInput()
      const outcome = await this.pauses.resume(scope, record, parsed)
      await this.context.audit(scope, 'resume_edit_approval', {
        resourceType: 'edit_approval',
        resourceId: record.id,
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          operation: 'resume',
          editId: record.id,
          checkpointId: outcome.resume.checkpointId,
          targetStage: outcome.resume.targetStage,
          performedSteps: outcome.resume.performedSteps,
          renderedCount: outcome.resume.renderedCount,
          idempotent: outcome.resume.idempotent,
          flowVersion: outcome.resume.flowVersion,
          stage: outcome.record.stage,
        },
      })
      const detail = await this.detailBody(scope, outcome.record)
      return { status: 200, body: { ...detail, resume: outcome.resume } }
    })
  }
}
