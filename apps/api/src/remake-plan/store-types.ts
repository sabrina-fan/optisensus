import type {
  Acceptance,
  RemakeAnalysisSummary,
  RemakePlanAnalysisStatus,
  RemakePlanRecord,
  RemakePlanScope,
  RemakePlanVersionRecord,
  RemakeReviewReport,
  RemakeRunRecord,
  RemakeRunStatus,
} from './types.ts'

export type AnalysisPatch = {
  readonly analysisStatus: RemakePlanAnalysisStatus
  readonly activeAnalysisId?: string | null
  readonly analysis?: RemakeAnalysisSummary | null
  readonly analysisError?: { readonly code: string; readonly message: string } | null
  readonly bumpGeneration?: boolean
}

export type RunCompletionPatch = {
  readonly status: 'succeeded' | 'failed'
  readonly outputVersionId?: string | null
  readonly outputSha256?: string | null
  readonly outputBytes?: number | null
  readonly fileName?: string | null
  readonly contentType?: string | null
  readonly manifest?: Record<string, unknown>
  readonly review?: RemakeReviewReport | null
  readonly errorCode?: string | null
  readonly errorMessage?: string | null
}

export type RemakePlanStore = {
  reserve(plan: RemakePlanRecord, state: Acceptance, fresh: boolean): Promise<void>
  checkpoint(plan: RemakePlanRecord, state: Acceptance): Promise<void>
  discard(plan: RemakePlanRecord, state: Acceptance): Promise<void>
  finish(
    plan: RemakePlanRecord,
    token: string,
    version: RemakePlanVersionRecord,
    result: RemakePlanRecord,
  ): Promise<void>
  createPlanWithVersion(plan: RemakePlanRecord, version: RemakePlanVersionRecord): Promise<void>
  findPlan(scope: RemakePlanScope, planId: string): Promise<RemakePlanRecord | null>
  findPlanByRequestKey(scope: RemakePlanScope, requestKey: string): Promise<RemakePlanRecord | null>
  listPlans(scope: RemakePlanScope, referenceId?: string): Promise<RemakePlanRecord[]>
  listVersions(scope: RemakePlanScope, planId: string): Promise<RemakePlanVersionRecord[]>
  findVersion(
    scope: RemakePlanScope,
    planId: string,
    version: number,
  ): Promise<RemakePlanVersionRecord | null>
  appendVersion(input: {
    scope: RemakePlanScope
    planId: string
    expectedVersion: number
    name: string
    version: RemakePlanVersionRecord
    analysis?: RemakeAnalysisSummary | null
    analysisStatus?: RemakePlanAnalysisStatus
    bumpGeneration?: boolean
    activeAnalysisId?: string | null
    analysisError?: { readonly code: string; readonly message: string } | null
  }): Promise<RemakePlanRecord | null>
  updateAnalysisGuarded(
    scope: RemakePlanScope,
    planId: string,
    expectedGeneration: number,
    patch: AnalysisPatch,
    allowedStatuses?: readonly RemakePlanAnalysisStatus[],
  ): Promise<RemakePlanRecord | null>
  startNewAnalysis(
    scope: RemakePlanScope,
    planId: string,
    patch: Omit<AnalysisPatch, 'bumpGeneration'>,
  ): Promise<RemakePlanRecord | null>
  createRun(record: RemakeRunRecord): Promise<RemakeRunRecord>
  findRun(scope: RemakePlanScope, planId: string, runId: string): Promise<RemakeRunRecord | null>
  findRunByRequestKey(
    scope: RemakePlanScope,
    planId: string,
    requestKey: string,
  ): Promise<RemakeRunRecord | null>
  listRuns(scope: RemakePlanScope, planId: string): Promise<RemakeRunRecord[]>
  transitionRunStatus(
    scope: RemakePlanScope,
    runId: string,
    from: readonly RemakeRunStatus[],
    data: {
      status: RemakeRunStatus
      attempt?: number
      cancelRequested?: boolean
      errorCode?: string | null
      errorMessage?: string | null
      startedAt?: Date | null
      completedAt?: Date | null
    },
  ): Promise<RemakeRunRecord | null>
  completeRunGuarded(
    scope: RemakePlanScope,
    runId: string,
    expectedAttempt: number,
    patch: RunCompletionPatch,
  ): Promise<RemakeRunRecord | null>
  markInFlightInterrupted(now: Date): Promise<number>
  disconnect(): Promise<void>
}
