import { taskConflict } from './project-history-tasks.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { AnimationContextService } from './animation-context.service.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { bindOriginal, checkLink } from './edit-approval-original.js'
import type { OriginalInput } from './edit-approval/input.js'
import { Inject, Injectable } from '@nestjs/common'
import { AnimationDatabaseService } from './animation-database.service.js'
import { AnimationError } from './animation/errors.js'
import { renderPlanForSnapshot, type AnimationRenderPlan } from './animation/snapshot.js'
import type { AnimationSnapshotRecord, AnimationTimeline } from './animation/types.js'
import { EditApprovalError } from './edit-approval/errors.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type {
  CreateFlowInput,
  EditFlowSnapshot,
  EditBinding,
  EditReferenceSource,
  LayoutSeed,
  ReferenceFrameRef,
} from './edit-approval/types.js'
import { layoutOptionOf } from './reference-proposals/layouts.js'
import { proposalMatchesState, syntheticState } from './reference-proposals/policy.js'
import type {
  ProposalContent,
  ProposalKind,
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceFrame,
  ReferenceState,
} from './reference-proposals/types.js'
import { ReferenceDatabaseService } from './reference-database.service.js'

type SnapshotOption = {
  animationSnapshotId: string
  title: string
  snapshotDigest: string
  timeline: AnimationTimeline
  createdAt: string
}

type ProposalOption = {
  proposalId: string
  title: string
  kind: ProposalKind
  revision: number
  layoutKey: string
  bindingKey: string
  analysisId: string | null
  matchesCurrentSource: boolean
  isActive: boolean
  createdAt: string
}

export type EditApprovalOptions = {
  snapshots: SnapshotOption[]
  proposals: ProposalOption[]
  state: {
    kind: ReferenceState['kind']
    bindingKey: string
    activeProposalId: string | null
  }
}

type ResolvedSnapshot = {
  record: AnimationSnapshotRecord
  plan: AnimationRenderPlan
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isValidStringList(value: unknown, min: number, max: number): value is string[] {
  if (!Array.isArray(value)) return false
  if (value.length < min || value.length > max) return false
  return value.every((entry) => typeof entry === 'string' && entry.length > 0)
}

function isValidLayoutContent(content: ProposalContent): boolean {
  if (!layoutOptionOf(content.layoutKey)) return false
  if (!isNonEmptyText(content.title)) return false
  if (!isValidStringList(content.palette, 2, 4)) return false
  if (!isNonEmptyText(content.typography)) return false
  return isValidStringList(content.motionNotes, 1, 5)
}

@Injectable()
export class EditApprovalBindingService {
  constructor(
    @Inject(EditorDatabaseService) private readonly editor: EditorDatabaseService,
    @Inject(AnimationContextService) private readonly context: AnimationContextService,
    @Inject(AnimationPlatformService) private readonly platform: AnimationPlatformService,
    @Inject(AnimationDatabaseService) private readonly animations: AnimationDatabaseService,
    @Inject(ReferenceDatabaseService) private readonly references: ReferenceDatabaseService,
  ) {}

  private async validateAssets(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    binding: EditBinding,
  ) {
    const { record } = await this.snapshotOf(scope, flow.animationSnapshotId)
    const assets = await this.context.assetStore()
    for (const source of [record.snapshot.input.asset, binding.referenceSource]) {
      if (!source) continue
      const asset = await assets.assetById(source.assetId, scope.workspaceId, scope.ownerNamespace)
      const ref = await assets.referenceFor(
        scope.projectId,
        source.assetId,
        scope.workspaceId,
        scope.ownerNamespace,
      )
      if (asset?.status !== 'active' || ref?.state !== 'active' || ref.platformVersionId !== source.versionId)
        taskConflict('原素材已失效或版本已变化。')
    }
  }
  async validateReopen(scope: EditApprovalHttpScope, flow: EditApprovalFlowRecord) {
    try {
      const { binding } = await this.resolve(scope, flow)
      if (
        binding.animationSnapshotDigest !== flow.animationSnapshotDigest ||
        binding.proposalRevision !== flow.proposalRevision ||
        binding.proposalBindingKey !== flow.proposalBindingKey
      )
        taskConflict('动画或提案版本已变化。')
      await this.validateAssets(scope, flow, binding)
      await this.authorizeOriginal(scope, flow)
    } catch (error) {
      if (error instanceof EditApprovalError) taskConflict(error.message)
      throw error
    }
  }
  async originalAccess(scope: EditApprovalHttpScope) {
    return { scope, editor: this.editor, assets: await this.context.assetStore(), platform: this.platform }
  }

  async authorizeOriginal(scope: EditApprovalHttpScope, flow: EditFlowSnapshot) {
    const original = flow.state.binding.original
    if (original) await checkLink(await this.originalAccess(scope), original)
  }

  async bind(scope: EditApprovalHttpScope, input: OriginalInput, flow: CreateFlowInput) {
    await bindOriginal(await this.originalAccess(scope), input, flow)
  }

  private async snapshotOf(scope: EditApprovalHttpScope, snapshotId: string): Promise<ResolvedSnapshot> {
    const store = await this.animations.store()
    const record = await store.findSnapshot(editApprovalScopeOf(scope), snapshotId)
    if (!record) {
      throw new EditApprovalError('EDIT_APPROVAL_SNAPSHOT_NOT_FOUND', '动画快照不存在或无权访问')
    }
    try {
      const plan = renderPlanForSnapshot(record.snapshot, record.snapshotDigest)
      return { record, plan }
    } catch (error) {
      if (!(error instanceof AnimationError)) throw error
      throw new EditApprovalError(
        'EDIT_APPROVAL_SNAPSHOT_INVALID',
        `动画快照不符合可渲染配方约定（${error.code}）`,
      )
    }
  }

  private async proposalRecord(
    scope: EditApprovalHttpScope,
    proposalId: string,
  ): Promise<{ proposal: ProposalRecord; state: ReferenceState }> {
    const store = await this.references.store()
    const refScope = editApprovalScopeOf(scope)
    const proposal = await store.findProposal(refScope, proposalId)
    if (!proposal) {
      throw new EditApprovalError('EDIT_APPROVAL_PROPOSAL_NOT_FOUND', '风格提案不存在或无权访问')
    }
    const state = (await store.findState(refScope)) ?? syntheticState(refScope)
    if (!proposalMatchesState(proposal, state)) {
      throw new EditApprovalError(
        'EDIT_APPROVAL_PROPOSAL_UNAVAILABLE',
        '风格提案绑定的来源与当前来源不一致，不能用于审批',
      )
    }
    return { proposal, state }
  }

  private layoutSeedOf(content: ProposalContent): LayoutSeed {
    if (!isValidLayoutContent(content)) {
      throw new EditApprovalError('EDIT_APPROVAL_PROPOSAL_INVALID', '风格提案内容不适用于画面审批')
    }
    return {
      layoutKey: content.layoutKey,
      title: content.title.trim(),
      palette: [...content.palette],
      typography: content.typography,
      motionNotes: [...content.motionNotes],
    }
  }

  private frameRefOf(frame: ReferenceFrame): ReferenceFrameRef {
    return {
      index: frame.index,
      fraction: frame.fraction,
      requestedSeconds: frame.requestedSeconds,
      pointSeconds: frame.pointSeconds,
      actualSeconds: frame.actualSeconds,
      versionId: frame.versionId,
      fileName: frame.fileName,
      sha256: frame.output.sha256,
      byteSize: frame.output.byteSize,
      width: frame.output.width,
      height: frame.output.height,
    }
  }

  private async referenceAnalysisOf(
    scope: EditApprovalHttpScope,
    proposal: ProposalRecord,
  ): Promise<ReferenceAnalysisRecord> {
    if (proposal.source.kind !== 'reference' || !proposal.analysisId) {
      throw new EditApprovalError('EDIT_APPROVAL_PROPOSAL_INVALID', '参考片提案缺少分析来源')
    }
    const store = await this.references.store()
    const analysis = await store.findAnalysis(editApprovalScopeOf(scope), proposal.analysisId)
    if (!analysis || analysis.bindingKey !== proposal.bindingKey) {
      throw new EditApprovalError('EDIT_APPROVAL_ANALYSIS_UNAVAILABLE', '参考片分析不可用，请重新分析参考片')
    }
    const source = proposal.source
    if (source.analysisId !== analysis.id) {
      throw new EditApprovalError(
        'EDIT_APPROVAL_PROPOSAL_UNAVAILABLE',
        '风格提案绑定的来源与当前来源不一致，不能用于审批',
      )
    }
    const sameInterval =
      source.interval.startSeconds === analysis.interval.startSeconds &&
      source.interval.endSeconds === analysis.interval.endSeconds
    if (!sameInterval) {
      throw new EditApprovalError(
        'EDIT_APPROVAL_PROPOSAL_UNAVAILABLE',
        '风格提案绑定的来源与当前来源不一致，不能用于审批',
      )
    }
    return analysis
  }

  private referenceSourceOf(analysis: ReferenceAnalysisRecord): EditReferenceSource {
    return {
      assetId: analysis.source.assetId,
      versionId: analysis.source.versionId,
      fileName: analysis.source.fileName,
      sha256: analysis.source.sha256,
      durationSeconds: analysis.source.durationSeconds,
    }
  }

  private async resolveReference(
    scope: EditApprovalHttpScope,
    proposal: ProposalRecord,
  ): Promise<{ frames: ReferenceFrameRef[]; binding: EditBinding }> {
    const analysis = await this.referenceAnalysisOf(scope, proposal)
    if (analysis.frames.length < 3) {
      throw new EditApprovalError(
        'EDIT_APPROVAL_ANALYSIS_UNAVAILABLE',
        '参考片关键帧不足 3 帧，请重新分析参考片',
      )
    }
    const indices = new Set(analysis.frames.map((frame) => frame.index))
    if (indices.size !== analysis.frames.length) {
      throw new EditApprovalError(
        'EDIT_APPROVAL_ANALYSIS_UNAVAILABLE',
        '参考片关键帧存在重复序号，请重新分析参考片',
      )
    }
    const frames = [...analysis.frames]
      .sort((left, right) => left.index - right.index)
      .map((frame) => this.frameRefOf(frame))
    const interval = {
      startSeconds: analysis.interval.startSeconds,
      endSeconds: analysis.interval.endSeconds,
    }
    return {
      frames,
      binding: {
        animationSnapshotId: '',
        animationSnapshotDigest: '',
        animationTitle: '',
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        proposalBindingKey: proposal.bindingKey,
        proposalTitle: proposal.content.title,
        proposalKind: proposal.kind,
        proposalLayoutKey: proposal.content.layoutKey,
        analysisId: analysis.id,
        referenceInterval: interval,
        referenceSource: this.referenceSourceOf(analysis),
      },
    }
  }

  private bindingFor(
    snapshot: ResolvedSnapshot,
    proposal: ProposalRecord,
    extras: {
      analysisId: string | null
      interval: { startSeconds: number; endSeconds: number } | null
      source: EditReferenceSource | null
    },
  ): EditBinding {
    return {
      animationSnapshotId: snapshot.record.id,
      animationSnapshotDigest: snapshot.plan.snapshotDigest,
      animationTitle: snapshot.plan.payload.title,
      proposalId: proposal.id,
      proposalRevision: proposal.revision,
      proposalBindingKey: proposal.bindingKey,
      proposalTitle: proposal.content.title,
      proposalKind: proposal.kind,
      proposalLayoutKey: proposal.content.layoutKey,
      analysisId: extras.analysisId,
      referenceInterval: extras.interval,
      referenceSource: extras.source,
    }
  }

  async resolve(
    scope: EditApprovalHttpScope,
    input: { animationSnapshotId: string; proposalId: string },
  ): Promise<CreateFlowInput> {
    const snapshot = await this.snapshotOf(scope, input.animationSnapshotId)
    const { proposal } = await this.proposalRecord(scope, input.proposalId)
    const layoutSeed = this.layoutSeedOf(proposal.content)
    const hint = proposal.content.frame === undefined ? {} : { proposalFrame: proposal.content.frame }
    if (proposal.kind === 'layouts') {
      return {
        title: proposal.content.title,
        binding: {
          ...hint,
          ...this.bindingFor(snapshot, proposal, {
            analysisId: null,
            interval: null,
            source: null,
          }),
        },
        timeline: { ...snapshot.plan.payload.timeline },
        layoutSeed,
        referenceFrames: [],
      }
    }
    const resolved = await this.resolveReference(scope, proposal)
    return {
      title: proposal.content.title,
      binding: {
        ...resolved.binding,
        ...hint,
        referencePalette: layoutSeed.palette,
        animationSnapshotId: snapshot.record.id,
        animationSnapshotDigest: snapshot.plan.snapshotDigest,
        animationTitle: snapshot.plan.payload.title,
      },
      timeline: { ...snapshot.plan.payload.timeline },
      layoutSeed: null,
      referenceFrames: resolved.frames,
    }
  }

  private async snapshotOptions(scope: EditApprovalHttpScope): Promise<SnapshotOption[]> {
    const store = await this.animations.store()
    const records = await store.listSnapshots(editApprovalScopeOf(scope))
    const result: SnapshotOption[] = []
    for (const record of records) {
      try {
        const plan = renderPlanForSnapshot(record.snapshot, record.snapshotDigest)
        result.push({
          animationSnapshotId: record.id,
          title: plan.payload.title,
          snapshotDigest: record.snapshotDigest,
          timeline: { ...plan.payload.timeline },
          createdAt: record.createdAt,
        })
      } catch (error) {
        if (!(error instanceof AnimationError)) throw error
      }
    }
    return result
  }

  private async optionsState(
    scope: EditApprovalHttpScope,
  ): Promise<{ state: ReferenceState; proposals: ProposalRecord[] }> {
    const store = await this.references.store()
    const refScope = editApprovalScopeOf(scope)
    const state = (await store.findState(refScope)) ?? syntheticState(refScope)
    const proposals = await store.listProposals(refScope)
    return { state, proposals }
  }

  async options(scope: EditApprovalHttpScope): Promise<EditApprovalOptions> {
    const snapshots = await this.snapshotOptions(scope)
    const { state, proposals } = await this.optionsState(scope)
    return {
      snapshots,
      proposals: proposals.map((proposal) => ({
        proposalId: proposal.id,
        title: proposal.content.title,
        kind: proposal.kind,
        revision: proposal.revision,
        layoutKey: proposal.content.layoutKey,
        bindingKey: proposal.bindingKey,
        analysisId: proposal.analysisId,
        matchesCurrentSource: proposalMatchesState(proposal, state),
        isActive: state.activeProposalId === proposal.id,
        createdAt: proposal.createdAt,
      })),
      state: {
        kind: state.kind,
        bindingKey: state.bindingKey,
        activeProposalId: state.activeProposalId,
      },
    }
  }
}
