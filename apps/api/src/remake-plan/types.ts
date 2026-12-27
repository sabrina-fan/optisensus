import type { WorkspaceRole } from '../access-policy.js'
import type { PopostEngineId } from '../popost/types.ts'

export type RemakeCameraMode = 'follow' | 'fixed' | 'push' | 'pull' | 'left' | 'right' | 'up' | 'down'
export type RemakeTransitionKind = 'cut' | 'dissolve' | 'fade' | 'wipe' | 'slide' | 'zoom'
export type RemakeDirection = 'left' | 'right' | 'up' | 'down'

export type RemakeReviewStatus = 'pending' | 'approved' | 'flagged'
export type RemakePlanAnalysisStatus = 'pending' | 'analyzing' | 'ready' | 'flagged' | 'failed' | 'cancelled'
export type RemakeRunKind = 'preview' | 'export'
export type RemakeRunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'

export type RemakeKeyframe = readonly [frame: number, dx: number, dy: number, zoom: number, angle: number]

export type RemakeTimeInterval = {
  readonly beginMs: number
  readonly endMs: number
}

export type RemakeSpeechAnalysisSnapshot = {
  readonly analysisId: string
  readonly status: 'normalizing' | 'analyzing' | 'succeeded' | 'failed' | 'cancelled'
  readonly durationMs: number | null
  readonly silence: {
    readonly noiseDb: number
    readonly minDurationMs: number
    readonly intervals: readonly RemakeTimeInterval[]
    readonly totalMs: number
  } | null
  readonly voice: {
    readonly source: 'model'
    readonly intervals: readonly RemakeTimeInterval[]
    readonly totalMs: number
  } | null
  readonly localVoice: {
    readonly frameMs: number
    readonly energyDb: number
    readonly minVoiceMs: number
    readonly minSilenceMs: number
    readonly padMs: number
    readonly intervals: readonly RemakeTimeInterval[]
    readonly totalMs: number
  } | null
  readonly voiceComparison: {
    readonly overlapMs: number
    readonly cloudVoiceMs: number
    readonly localVoiceMs: number
    readonly consistent: boolean
  } | null
  readonly speechRate: {
    readonly value: number | null
    readonly spokenCharacters: number
    readonly effectiveMs: number | null
    readonly excludedPauseMs: number
    readonly wordCount: number
    readonly timedWordCount: number
  } | null
  readonly review: {
    readonly required: boolean
    readonly reasons: readonly string[]
  } | null
}

export type RemakeVoiceAudit = {
  readonly shortVoiceMissed: boolean
  readonly shortVoiceIntervals: readonly RemakeTimeInterval[]
  readonly musicFalsePositive: boolean
  readonly musicRiskIntervals: readonly RemakeTimeInterval[]
  readonly noValidVoice: boolean
  readonly reviewRequired: boolean
  readonly speechRate: number | null
  readonly reasons: readonly string[]
  readonly notes: readonly string[]
}

type RemakeShotSource = {
  readonly kind: 'reference'
  readonly referenceId: string
  readonly assetId: string
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sha256: string
  readonly startFrame: number
  readonly endFrame: number
}

export type RemakeShotReplacement = {
  readonly assetId: string
  readonly versionId: string
  readonly objectVersion: string
  readonly sha256: string
  readonly contentType: string
  readonly fileName: string
  readonly kind: 'image' | 'video'
}

type RemakeShotReview = {
  readonly status: RemakeReviewStatus
  readonly note: string | null
  readonly confirmedVersion: number | null
  readonly confirmedShotDigest: string | null
  readonly reviewedByUserId: string | null
  readonly reviewedAt: string | null
}

export type RemakeOcrLine = {
  readonly frameTimeMs: number
  readonly text: string
  readonly box: readonly [number, number, number, number]
  readonly confidence: number | null
}

export type RemakeShot = {
  readonly index: number
  readonly startFrame: number
  readonly endFrame: number
  readonly frames: number
  readonly transition: RemakeTransitionKind
  readonly transitionFrames: number
  readonly direction: RemakeDirection
  readonly camera: RemakeCameraMode
  readonly amount: number
  readonly cameraLabel?: string
  readonly cameraKeys: readonly RemakeKeyframe[]
  readonly objectKeys: readonly RemakeKeyframe[]
  readonly mediaKeys: readonly RemakeKeyframe[] | null
  readonly activity: readonly number[]
  readonly flashes: readonly number[]
  readonly color: string
  readonly palette: readonly string[]
  readonly confidence: number
  readonly ocrText: readonly RemakeOcrLine[]
  readonly ocrBlocked: string | null
  readonly source: RemakeShotSource
  readonly replacement: RemakeShotReplacement | null
  readonly heading: string
  readonly body: string
  readonly hideText: boolean
  readonly review: RemakeShotReview
}

export type RemakeAudioConfig = { readonly volume: number } & (
  | { readonly sound: 'original' | 'silent' }
  | {
      readonly sound: 'dub'
      readonly dub: import('../popost/types.ts').DubSettings
      readonly voice: import('../popost/types.ts').PopostVoiceSettings
      readonly recordings: readonly (string | null)[]
    }
)

export type RemakeDepthRef = {
  readonly jobId: string
  readonly trackedFrames: number
  readonly cameraCompensated: boolean
  readonly applied: boolean
}

export type RemakePlanSnapshot = {
  readonly format: 'optisensus.remake-plan@1'
  readonly name: string
  readonly referenceId: string
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sourceSha256: string
  readonly width: number
  readonly height: number
  readonly fps: 30
  readonly frames: number
  readonly durationSeconds: number
  readonly fontFamily: string
  readonly audio: RemakeAudioConfig
  readonly depth: RemakeDepthRef | null
  readonly shots: readonly RemakeShot[]
}

type RemakeAnalysisSound = {
  readonly hasAudio: boolean
  readonly silent: boolean
  readonly waveform: readonly number[]
  readonly speech: RemakeSpeechAnalysisSnapshot | null
  readonly voiceAudit: RemakeVoiceAudit | null
}

export type RemakeAnalysisSummary = {
  readonly frames: number
  readonly fps: 30
  readonly width: number
  readonly height: number
  readonly officialCuts: number
  readonly extraCuts: number
  readonly shotCount: number
  readonly ocrEnabled: boolean
  readonly depthJobId: string | null
  readonly depthApplied: boolean
  readonly sound: RemakeAnalysisSound
  readonly notes: readonly string[]
}

export type RemakePlanScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
}

export type RemakePlanHttpScope = RemakePlanScope & {
  readonly userId: string
  readonly role: WorkspaceRole
  readonly canWrite: boolean
}

export type OcrDispatch = {
  key: string
  frameTimeMs: number
  assetVersionId: string
  digest: string
  invocationId?: string
  resubmitted?: boolean
}

export type PreparedAnalysis = {
  analyzed: Pick<RemakeAnalysisSummary, 'width' | 'height' | 'frames' | 'officialCuts' | 'extraCuts'> &
    Pick<RemakeAnalysisSound, 'hasAudio' | 'silent' | 'waveform'>
  shots: RemakeShot[]
  depth: RemakeDepthRef | null
  notes: string[]
  ocrEnabled: boolean
}

export type Acceptance = {
  initial: boolean
  previousStatus: RemakePlanAnalysisStatus
  actor: string
  hash: string
  leaseUntil: number
  token: string
  ocr: OcrDispatch[]
  speechKey?: string
  speechResubmitted?: boolean
  speechRequest?: import('../speech-gateway.client.js').SpeechAnalysisLookupInput
  prepared?: PreparedAnalysis
  analysisId?: string
}

export type PendingAnalysis = { acceptance: Acceptance; previous: RemakeAnalysisSummary | null }

export type RemakePlanRecord = {
  readonly acceptance?: Acceptance
  readonly id: string
  readonly scope: RemakePlanScope
  readonly referenceId: string
  readonly requestKey: string
  readonly requestHash: string
  readonly name: string
  readonly latestVersion: number
  readonly analysisStatus: RemakePlanAnalysisStatus
  readonly analysisGeneration: number
  readonly activeAnalysisId: string | null
  readonly analysis: RemakeAnalysisSummary | null
  readonly analysisError: { readonly code: string; readonly message: string } | null
  readonly createdByUserId: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type RemakePlanVersionRecord = {
  readonly id: string
  readonly scope: RemakePlanScope
  readonly planId: string
  readonly version: number
  readonly name: string
  readonly snapshot: RemakePlanSnapshot
  readonly snapshotDigest: string
  readonly createdByUserId: string
  readonly createdAt: string
}

export type RemakeMotionAuditEntry = {
  readonly shot: number
  readonly activity: number
  readonly quiet: boolean
  readonly peakOffset?: number
}

export type RemakeDubComparison = {
  readonly coveredPauses: readonly RemakeTimeInterval[] | null
  readonly possibleMisses: readonly RemakeTimeInterval[] | null
}

export type RemakeReviewReport = {
  readonly dubbing?: {
    comparison: RemakeDubComparison | null
    analysis: import('../popost/dub-media.ts').PreparedDub['audit']
    scenes: readonly (Record<string, unknown> | null)[]
  }
  readonly referenceFrames: number
  readonly outputFrames: number
  readonly audioSeconds: number
  readonly audioMatch: number | null
  readonly fileHash: string
  readonly unreplacedShots: readonly number[]
  readonly replacedShots: readonly number[]
  readonly depthUsedShots: readonly number[]
  readonly flagged: readonly number[]
  readonly timing: readonly RemakeMotionAuditEntry[]
  readonly voiceAudit: RemakeVoiceAudit | null
  readonly notes: readonly string[]
}

export type RemakeRunRecord = {
  readonly id: string
  readonly scope: RemakePlanScope
  readonly planId: string
  readonly version: number
  readonly requestKey: string
  readonly requestHash: string
  readonly kind: RemakeRunKind
  readonly engine: PopostEngineId
  readonly status: RemakeRunStatus
  readonly attempt: number
  readonly cancelRequested: boolean
  readonly snapshotDigest: string
  readonly planDigest: string
  readonly outputVersionId: string | null
  readonly outputSha256: string | null
  readonly outputBytes: number | null
  readonly fileName: string | null
  readonly contentType: string | null
  readonly manifest: Record<string, unknown>
  readonly review: RemakeReviewReport | null
  readonly errorCode: string | null
  readonly errorMessage: string | null
  readonly startedAt: string | null
  readonly completedAt: string | null
  readonly createdByUserId: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type RemakeShotPatch = {
  readonly index: number
  readonly replacement?: RemakeShotReplacement | null
  readonly camera?: RemakeCameraMode
  readonly amount?: number
  readonly transition?: RemakeTransitionKind
  readonly transitionFrames?: number
  readonly direction?: RemakeDirection
  readonly heading?: string
  readonly body?: string
  readonly hideText?: boolean
}

export type RemakeRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}
