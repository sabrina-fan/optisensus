import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { ReferenceContextService } from './reference-context.service.js'
import { recordAnalysisAudit, recordProposalAudit } from './reference-http-audit.js'
import {
  accessibleVideoLink,
  analysisReplayMatches,
  layoutProposalRecord,
  referenceProposalRecord,
  sourceSnapshot,
  stateRecordFor,
} from './reference-http-records.js'
import {
  referenceActorOf,
  type ReferenceHttpScope,
  type ReferenceRoute,
  referenceScopeOf,
} from './reference-http-support.js'
import { ReferenceModelService } from './reference-model.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import { applyContentEdit } from './reference-proposals/content.js'
import { ReferenceError } from './reference-proposals/errors.js'
import {
  parseActivateBody,
  parseAnalysisBody,
  parseEditBody,
  parseLayoutBody,
  parseProposalBody,
} from './reference-proposals/input.js'
import {
  bindingKeyOf,
  checkIntervalAgainstDuration,
  planFrames,
  precheckInterval,
} from './reference-proposals/interval.js'
import { defaultLayoutContent, layoutOptionOf, layoutOptionsView } from './reference-proposals/layouts.js'
import {
  analysisMatchesState,
  proposalMatchesState,
  proposalReplayConflicts,
  syntheticState,
} from './reference-proposals/policy.js'
import type {
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceFrame,
  ReferencePlayback,
  ReferenceScope,
  ReferenceState,
} from './reference-proposals/types.js'
import type { ReferenceStore } from './reference-store.js'
import { analysisDetailView, overviewView, proposalView, type FramePlaybacks } from './reference-views.js'

@Injectable()
export class ReferenceHttpService {
  constructor(
    @Inject(ReferenceContextService) private readonly context: ReferenceContextService,
    @Inject(ReferencePlatformService) private readonly platform: ReferencePlatformService,
    @Inject(ReferenceModelService) private readonly model: ReferenceModelService,
  ) {}

  private async effectiveState(store: ReferenceStore, scope: ReferenceScope): Promise<ReferenceState> {
    return (await store.findState(scope)) ?? syntheticState(scope)
  }

  private async framePlaybacks(scope: ReferenceHttpScope, frames: ReferenceFrame[]): Promise<FramePlaybacks> {
    const actor = referenceActorOf(scope)
    const playbacks = new Map<number, ReferencePlayback>()
    for (const frame of frames) {
      playbacks.set(frame.index, await this.platform.playback(actor, frame.versionId))
    }
    return playbacks
  }

  overview(route: ReferenceRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_reference_overview', false, async (scope) => {
      const store = await this.context.store()
      const refScope = referenceScopeOf(scope)
      const state = await this.effectiveState(store, refScope)
      const analyses = await store.listAnalyses(refScope)
      const proposals = await store.listProposals(refScope)
      return {
        status: 200,
        body: {
          status: 'ok',
          overview: overviewView({ state, layouts: layoutOptionsView(), analyses, proposals }),
        },
      }
    })
  }

  private async replayAnalysis(
    scope: ReferenceHttpScope,
    existing: ReferenceAnalysisRecord,
    input: { assetId: string; versionId: string; startSeconds: number; endSeconds: number },
  ): Promise<AccessResult> {
    if (!analysisReplayMatches(existing, input)) {
      throw new ReferenceError('CY_REFERENCE_REQUEST_CONFLICT', '幂等键对应不同的参考片分析请求')
    }
    const store = await this.context.store()
    const state = await this.effectiveState(store, referenceScopeOf(scope))
    const playbacks = await this.framePlaybacks(scope, existing.frames)
    return {
      status: 200,
      body: { status: 'ok', replayed: true, analysis: analysisDetailView(existing, state, playbacks) },
    }
  }

  private async createAnalysis(
    scope: ReferenceHttpScope,
    requestKey: string,
    input: { assetId: string; versionId: string; startSeconds: number; endSeconds: number },
    body: unknown,
  ): Promise<AccessResult> {
    const started = Date.now()
    const refScope = referenceScopeOf(scope)
    const store = await this.context.store()
    const assets = await this.context.assetStore()
    const { asset, link } = await accessibleVideoLink(assets, refScope, input)
    const actor = referenceActorOf(scope)
    const probe = await this.platform.probe(actor, link)
    const interval = { startSeconds: input.startSeconds, endSeconds: input.endSeconds }
    const intervalError = checkIntervalAgainstDuration(probe, interval)
    if (intervalError) throw intervalError
    const frames: ReferenceFrame[] = []
    for (const plan of planFrames(probe, interval)) {
      frames.push(await this.platform.extractFrame(actor, link, probe, plan))
    }
    const source = sourceSnapshot(asset, link, probe)
    const playbacks = await this.framePlaybacks(scope, frames)
    const stored = await store.createAnalysis({
      id: `cyref-ana-${randomUUID()}`,
      scope: refScope,
      requestKey,
      bindingKey: bindingKeyOf(source, interval),
      source,
      interval,
      probe,
      frames,
      createdByUserId: scope.userId,
      createdAt: new Date().toISOString(),
    })
    const current = await store.findState(refScope)
    const saved = await store.saveState(
      stateRecordFor(current, refScope, scope.userId, {
        kind: 'reference',
        bindingKey: stored.bindingKey,
        detail: { analysisId: stored.id, source: stored.source, interval: stored.interval },
        activeProposalId: null,
      }),
    )
    await recordAnalysisAudit(this.context, {
      scope,
      action: 'create_reference_analysis',
      record: stored,
      started,
      body,
    })
    return {
      status: 201,
      body: { status: 'ok', replayed: false, analysis: analysisDetailView(stored, saved, playbacks) },
    }
  }

  analyze(route: ReferenceRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_reference_analysis', true, async (scope) => {
      const input = parseAnalysisBody(body)
      if (!input) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const precheck = precheckInterval(input.startSeconds, input.endSeconds)
      if (precheck) throw precheck
      const requestKey = input.requestKey ?? `cyref-analysis-${randomUUID()}`
      const store = await this.context.store()
      const existing = await store.findAnalysisByRequestKey(referenceScopeOf(scope), requestKey)
      if (existing) return this.replayAnalysis(scope, existing, input)
      return this.createAnalysis(scope, requestKey, input, body)
    })
  }

  getAnalysis(route: ReferenceRoute, analysisId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_reference_analysis', false, async (scope) => {
      const store = await this.context.store()
      const refScope = referenceScopeOf(scope)
      const analysis = await store.findAnalysis(refScope, analysisId)
      if (!analysis) throw new ReferenceError('CY_REFERENCE_ANALYSIS_NOT_FOUND', '参考片分析不存在或无权访问')
      const state = await this.effectiveState(store, refScope)
      const playbacks = await this.framePlaybacks(scope, analysis.frames)
      return {
        status: 200,
        body: { status: 'ok', analysis: analysisDetailView(analysis, state, playbacks) },
      }
    })
  }

  async createProposal(route: ReferenceRoute, analysisId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_reference_proposal', true, async (scope) => {
      const started = Date.now()
      const input = parseProposalBody(body)
      if (!input) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const refScope = referenceScopeOf(scope)
      const store = await this.context.store()
      const analysis = await store.findAnalysis(refScope, analysisId)
      if (!analysis) throw new ReferenceError('CY_REFERENCE_ANALYSIS_NOT_FOUND', '参考片分析不存在或无权访问')
      const state = await this.effectiveState(store, refScope)
      if (!analysisMatchesState(analysis, state)) {
        throw new ReferenceError('CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH', '参考片分析已不是当前来源')
      }
      const requestKey = input.idempotencyKey ?? `cyref-prop-${randomUUID()}`
      const existing = await store.findProposalByRequestKey(refScope, requestKey)
      if (existing) {
        return this.replayProposal(state, existing, {
          kind: 'reference',
          analysisId: analysis.id,
          profileKey: input.profileKey,
          parameters: input.parameters,
        })
      }
      const result = await this.model.propose({
        scope: refScope,
        userId: scope.userId,
        profileKey: input.profileKey,
        parameters: input.parameters,
        requestKey,
        analysis,
      })
      const record = referenceProposalRecord({
        scope: refScope,
        userId: scope.userId,
        requestKey,
        profileKey: input.profileKey,
        analysis,
        content: result.content,
        invocation: result.invocation,
      })
      const stored = await store.createProposal(record)
      await recordProposalAudit(this.context, {
        scope,
        action: 'create_reference_proposal',
        record: stored,
        started,
        body,
        summary: { profileKey: input.profileKey, invocationId: result.invocation.invocationId },
      })
      return {
        status: 201,
        body: { status: 'ok', replayed: false, proposal: proposalView(stored, state) },
      }
    })
  }

  private replayProposal(
    state: ReferenceState,
    existing: ProposalRecord,
    expected: Parameters<typeof proposalReplayConflicts>[1],
  ): AccessResult {
    if (proposalReplayConflicts(existing, expected)) {
      throw new ReferenceError('CY_REFERENCE_REQUEST_CONFLICT', '幂等键对应不同的风格提案请求')
    }
    return {
      status: 200,
      body: { status: 'ok', replayed: true, proposal: proposalView(existing, state) },
    }
  }

  async createLayoutProposal(route: ReferenceRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_layout_proposal', true, async (scope) => {
      const started = Date.now()
      const input = parseLayoutBody(body)
      if (!input) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const refScope = referenceScopeOf(scope)
      const store = await this.context.store()
      const state = await this.effectiveState(store, refScope)
      if (state.kind === 'reference') {
        throw new ReferenceError('CY_REFERENCE_LAYOUT_UNAVAILABLE', '当前已有参考片，无参考排版提案不可用')
      }
      const requestKey = input.requestKey ?? `cyref-layout-${randomUUID()}`
      const existing = await store.findProposalByRequestKey(refScope, requestKey)
      if (existing) {
        return this.replayProposal(state, existing, {
          kind: 'layouts',
          analysisId: null,
          profileKey: null,
          parameters: {},
          layoutKey: input.layoutKey,
        })
      }
      const option = layoutOptionOf(input.layoutKey)
      if (!option) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const record = layoutProposalRecord({
        scope: refScope,
        userId: scope.userId,
        requestKey,
        content: defaultLayoutContent(option),
      })
      const stored = await store.createProposal(record)
      await recordProposalAudit(this.context, {
        scope,
        action: 'create_layout_proposal',
        record: stored,
        started,
        body,
        summary: { layoutKey: option.key },
      })
      return {
        status: 201,
        body: { status: 'ok', replayed: false, proposal: proposalView(stored, state) },
      }
    })
  }

  getProposal(route: ReferenceRoute, proposalId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_style_proposal', false, async (scope) => {
      const store = await this.context.store()
      const refScope = referenceScopeOf(scope)
      const proposal = await store.findProposal(refScope, proposalId)
      if (!proposal) throw new ReferenceError('CY_REFERENCE_PROPOSAL_NOT_FOUND', '风格提案不存在或无权访问')
      const state = await this.effectiveState(store, refScope)
      return { status: 200, body: { status: 'ok', proposal: proposalView(proposal, state) } }
    })
  }

  async editProposal(route: ReferenceRoute, proposalId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'edit_style_proposal', true, async (scope) => {
      const started = Date.now()
      const input = parseEditBody(body)
      if (!input) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const refScope = referenceScopeOf(scope)
      const store = await this.context.store()
      const proposal = await store.findProposal(refScope, proposalId)
      if (!proposal) throw new ReferenceError('CY_REFERENCE_PROPOSAL_NOT_FOUND', '风格提案不存在或无权访问')
      if (input.expectedRevision !== proposal.revision) {
        throw new ReferenceError('CY_REFERENCE_PROPOSAL_CONFLICT', '风格提案已被更新，请刷新后重试')
      }
      const frameCount = proposal.source.kind === 'reference' ? proposal.source.frames.length : 0
      const content = applyContentEdit(proposal.content, input.changes, proposal.kind, frameCount)
      if (!content) throw new ReferenceError('CY_REFERENCE_PROPOSAL_INVALID', '风格提案内容不合法')
      const now = new Date().toISOString()
      const revision = proposal.revision + 1
      const history = [
        ...proposal.history,
        { revision, content, editedByUserId: scope.userId, editedAt: now },
      ]
      const updated = await store.updateProposal(refScope, proposal.id, input.expectedRevision, {
        content,
        history,
        revision,
        editedByUserId: scope.userId,
        updatedAt: now,
      })
      if (!updated)
        throw new ReferenceError('CY_REFERENCE_PROPOSAL_CONFLICT', '风格提案已被更新，请刷新后重试')
      const state = await this.effectiveState(store, refScope)
      const saved: ProposalRecord = {
        ...proposal,
        content,
        history,
        revision,
        editedByUserId: scope.userId,
        updatedAt: now,
      }
      await recordProposalAudit(this.context, {
        scope,
        action: 'edit_style_proposal',
        record: saved,
        started,
        body,
        summary: { revision },
      })
      return { status: 200, body: { status: 'ok', proposal: proposalView(saved, state) } }
    })
  }

  async activateProposal(route: ReferenceRoute, proposalId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'activate_style_proposal', true, async (scope) => {
      const started = Date.now()
      if (!parseActivateBody(body)) throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '请求参数不合法')
      const refScope = referenceScopeOf(scope)
      const store = await this.context.store()
      const proposal = await store.findProposal(refScope, proposalId)
      if (!proposal) throw new ReferenceError('CY_REFERENCE_PROPOSAL_NOT_FOUND', '风格提案不存在或无权访问')
      const current = await store.findState(refScope)
      const state = current ?? syntheticState(refScope)
      if (!proposalMatchesState(proposal, state)) {
        throw new ReferenceError(
          'CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH',
          '风格提案绑定的参考片来源与当前来源不一致，不能启用',
        )
      }
      const saved = await store.saveState(
        stateRecordFor(current, refScope, scope.userId, {
          kind: state.kind,
          bindingKey: state.bindingKey,
          detail: state.detail,
          activeProposalId: proposal.id,
        }),
      )
      await recordProposalAudit(this.context, {
        scope,
        action: 'activate_style_proposal',
        record: proposal,
        started,
        body,
        summary: { active: true },
      })
      return { status: 200, body: { status: 'ok', proposal: proposalView(proposal, saved) } }
    })
  }
}
