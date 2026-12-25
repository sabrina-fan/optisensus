import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalRenderService } from './edit-approval-render.service.js'
import { flowSummaryView, flowDetailView } from './edit-approval-views.js'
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
  parseReviseBody,
  parseRevokeBody,
  parseVersionBody,
  type ApprovalBody,
} from './edit-approval/input.js'
import type {
  EditActionResult,
  EditApprovalFlowRecord,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'
import {
  type EditApprovalHttpScope,
  type EditApprovalRoute,
  editApprovalScopeOf,
} from './edit-approval-http-support.js'
import { flowSnapshotOf, loadFlow, persistResult, verificationFacts } from './edit-approval-http-helpers.js'
import { requestDigestOf } from './observability-records.js'

type SavedOutcome = {
  record: EditApprovalFlowRecord
  result: EditActionResult
  snapshot: LockedScreenshotSnapshot | null
  artifact: RenderArtifact | null
}

function invalidInput(): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '请求参数不合法')
}

function lockInputOf(body: ApprovalBody) {
  return {
    version: body.version,
    ...(body.slot === null ? {} : { slot: body.slot }),
    ...(body.frameIndices === null ? {} : { frameIndices: body.frameIndices }),
  }
}

@Injectable()
export class EditApprovalHttpService {
  constructor(
    @Inject(EditApprovalContextService) private readonly context: EditApprovalContextService,
    @Inject(EditApprovalBindingService) private readonly binding: EditApprovalBindingService,
    @Inject(EditApprovalRenderService) private readonly render: EditApprovalRenderService,
  ) {}

  private async detailBody(
    scope: EditApprovalHttpScope,
    record: EditApprovalFlowRecord,
  ): Promise<Record<string, unknown>> {
    const store = await this.context.store()
    const events = await store.listEvents(editApprovalScopeOf(scope), record.id)
    const playbacks = await this.render.playbacks(scope, flowSnapshotOf(record))
    return { status: 'ok', edit: flowDetailView(record, events, playbacks) }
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
      if (!parsed) throw invalidInput()
      const resolved = await this.binding.resolve(scope, parsed)
      const now = new Date().toISOString()
      const outcome = initialEditFlow(resolved, scope.userId, now)
      const record: EditApprovalFlowRecord = {
        id: `eda_${randomUUID()}`,
        scope: editApprovalScopeOf(scope),
        animationSnapshotId: resolved.binding.animationSnapshotId,
        animationSnapshotDigest: resolved.binding.animationSnapshotDigest,
        proposalId: resolved.binding.proposalId,
        proposalRevision: resolved.binding.proposalRevision,
        proposalBindingKey: resolved.binding.proposalBindingKey,
        screenshotMode: outcome.flow.state.screenshotMode,
        stage: outcome.flow.stage,
        version: outcome.flow.version,
        state: outcome.flow.state,
        createdByUserId: scope.userId,
        createdAt: now,
        updatedByUserId: scope.userId,
        updatedAt: now,
      }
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
    const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
      actorUserId: scope.userId,
      now,
    })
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
    if (!snapshot) throw invalidInput()
    const artifact = await this.render.renderArtifact(scope, flow, snapshot, 'final', {
      userId: scope.userId,
      approval: { approvalId: approval.id, approvedByUserId: scope.userId },
    })
    const result = completeSampleApproval(flow, approval, artifact, scope.userId, now)
    const store = await this.context.store()
    const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
      actorUserId: scope.userId,
      now,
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

  private async auditOutcome(
    scope: EditApprovalHttpScope,
    input: {
      action: string
      body: unknown
      started: number
      outcome: SavedOutcome
      extra: Record<string, unknown>
    },
  ): Promise<void> {
    const { action, body, started, outcome, extra } = input
    await this.context.audit(scope, action, {
      resourceType: 'edit_approval',
      resourceId: outcome.record.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: {
        editId: outcome.record.id,
        stage: outcome.result.flow.stage,
        version: outcome.result.flow.version,
        snapshotDigest: outcome.snapshot?.digest ?? outcome.result.event.snapshotDigest,
        ...verificationFacts(outcome.result),
        ...extra,
      },
    })
  }

  approvals(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'approve_edit_stage', true, async (scope) => {
      const started = Date.now()
      const parsed = parseApprovalBody(body)
      if (!parsed) throw invalidInput()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const outcome = await this.approveOutcome(scope, record, parsed)
      const action =
        parsed.decision === 'reject'
          ? 'reject_edit_stage'
          : parsed.stage === 'screenshots'
            ? 'approve_edit_screenshots'
            : 'approve_edit_sample'
      await this.auditOutcome(scope, {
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
    return this.context.run(route, 'rechoose_edit_candidates', true, async (scope) => {
      const started = Date.now()
      const parsed = parseVersionBody(body)
      if (!parsed) throw invalidInput()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const now = new Date().toISOString()
      const result = rechooseCandidates(flowSnapshotOf(record), parsed, scope.userId, now)
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      await this.auditOutcome(scope, {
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
    return this.context.run(route, 'revoke_edit_approval', true, async (scope) => {
      const started = Date.now()
      const parsed = parseRevokeBody(body)
      if (!parsed) throw invalidInput()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const now = new Date().toISOString()
      const result = revokeApprovals(flowSnapshotOf(record), parsed, scope.userId, now)
      const saved = await persistResult(store, editApprovalScopeOf(scope), record, result, {
        actorUserId: scope.userId,
        now,
      })
      await this.auditOutcome(scope, {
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
    return this.context.run(route, 'revise_edit_version', true, async (scope) => {
      const started = Date.now()
      const parsed = parseReviseBody(body)
      if (!parsed) throw invalidInput()
      const store = await this.context.store()
      const record = await loadFlow(store, editApprovalScopeOf(scope), editId)
      const resolved = await this.binding.resolve(scope, {
        animationSnapshotId: parsed.animationSnapshotId ?? record.animationSnapshotId,
        proposalId: parsed.proposalId ?? record.proposalId,
      })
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
      await this.auditOutcome(scope, {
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
}
