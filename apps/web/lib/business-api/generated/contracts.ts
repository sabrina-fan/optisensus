// 由 node tools/dev/api-types.mts --write 生成。仅含浏览器成功契约。
export interface Contracts {
  'ic.promptLibrary.deletePromptEntry': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/delete'
  } & { request: DeletePromptPayload; response: { status: 'ok'; prompt: PromptDeletion } }
  'cy.manuscript.fetchManuscriptState': {
    route: 'GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts'
  } & { response: { status: 'ok'; manuscript: ManuscriptState } }
  'cy.manuscript.fetchManuscriptRevision': {
    route: 'GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/revisions/:revision'
  } & { response: { status: 'ok'; detail: ManuscriptRevisionDetail } }
  'cy.manuscript.requestManuscriptAnalysis': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/analyze'
  } & { request: AnalyzeManuscriptInput; response: { status: 'ok'; analysis: ManuscriptAnalysis } }
  'cy.manuscript.initializeManuscript': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/init'
  } & { request: InitManuscriptInput; response: { status: 'ok'; manuscript: ManuscriptState } }
  'cy.manuscript.saveManuscriptRevision': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/revisions'
  } & {
    request: {
      manuscript: ManuscriptSourceInput
      timeline: ManuscriptTimelineInput
      recognizedCues: Array<CueInput>
      finalCues: Array<FinalCueInput>
      insertions: Array<InsertionInput>
      expectedRevision: number
    }
    response: { status: 'ok'; manuscript: ManuscriptState }
  }
  'jm.finals.composeFinalVersion': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions'
  } & {
    request:
      | { expectedVersion: number; watermarkErase: false; licenseAuthorized: true }
      | {
          expectedVersion: number
          watermarkErase: false
          licenseAuthorized: false
          watermarkMode: 'preserve'
          materialAuthorized: true
        }
    response: {
      status: 'ok'
      composition: CompositionView
      state: {
        policy: JmCompositionPolicyView
        taskId: string
        taskStatus: 'complete' | 'draft' | 'review' | 'reviewing'
        ready: boolean
        blockers: Array<JmSegmentReviewBlocker>
        segments: Array<FinalCompositionsSegmentView>
        currentCompositionId: null | string
        compositions: Array<CompositionView>
        status: 'ok'
      }
    }
  }
  'jm.finals.fetchFinalCompositions': {
    route: 'GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions'
  } & {
    response: {
      policy: JmCompositionPolicyView
      taskId: string
      taskStatus: 'complete' | 'draft' | 'review' | 'reviewing'
      ready: boolean
      blockers: Array<JmSegmentReviewBlocker>
      segments: Array<FinalCompositionsSegmentView>
      currentCompositionId: null | string
      compositions: Array<CompositionView>
      status: 'ok'
    }
  }
  'jm.finals.issueFinalCompositionReadGrant': {
    route: 'POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions/:compositionId/read-grants'
  } & { request: JmFinalReadGrantInput; response: { status: 'ok'; grant: JmReadGrantView } }
  'shared.admin.updateAdminSettings': {
    route: 'PUT /v1/workbench/workspaces/:workspaceId/admin/settings'
  } & {
    request: { name: string }
    response: {
      status: 'ok'
      workspace: { id: string; name: string }
      role: 'admin' | 'member' | 'viewer'
      workbenches: Array<{ workbench: 'cy' | 'ic' | 'jm'; label: string }>
    }
  }
  'shared.admin.fetchAdminSettings': { route: 'GET /v1/workbench/workspaces/:workspaceId/admin/settings' } & {
    response: {
      status: 'ok'
      workspace: { id: string; name: string }
      role: 'admin'
      workbenches: Array<{ workbench: 'cy' | 'ic' | 'jm'; label: string }>
    }
  }
}
type PromptDeletion = {
  id: string
  title: string
  categoryCode: string
  version: number
  status: 'deleted'
  updatedAt: string
  deletedAt: string
}
type DeletePromptPayload = { expectedVersion: number }
type ManuscriptTimeline = { fps: number; frameCount: number; durationSeconds: number }
type SourcePlanSegment = {
  kind: 'source'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
}
type ManuscriptRevisionSummary = {
  revision: number
  kind: 'initial' | 'revision'
  description: string
  createdAt: string
  createdByUserId: string
  timeline: ManuscriptTimeline
  source: {
    format: 'docx' | 'md' | 'paste' | 'txt'
    fileName: string
    byteSize: number
    parsedBy: 'browser' | 'paste'
    digest: string
    charCount: number
    paragraphCount: number
  }
  mode: 'aligned' | 'mismatch' | 'transcribed'
  similarity: number
  cueCount: number
  correctedCount: number
  editedCount: number
  punctuationIssueCount: number
  insertionCount: number
  planSegments: Array<
    | SourcePlanSegment
    | {
        kind: 'insertion'
        fromFrame: number
        toFrame: number
        startSeconds: number
        endSeconds: number
        insertionId: string
        assetId: string
        versionId: string
        label: string
      }
  >
}
type ManuscriptSource = {
  format: 'docx' | 'md' | 'paste' | 'txt'
  fileName: string
  byteSize: number
  parsedBy: 'browser' | 'paste'
  digest: string
  charCount: number
  text: string
  paragraphs: Array<string>
}
type AlignmentCorrection = { cueId: string; before: string; after: string }
type AlignmentState = {
  mode: 'aligned' | 'mismatch' | 'transcribed'
  similarity: number
  corrections: Array<AlignmentCorrection>
}
type RecognizeCue = { id: string; fromFrame: number; toFrame: number; text: string }
type ManuscriptCue = {
  id: string
  fromFrame: number
  toFrame: number
  heardText: string
  autoText: string
  text: string
  corrected: boolean
  edited: boolean
}
type PunctuationIssue = {
  index: number
  paragraphIndex: number
  char: string
  kind: 'ascii-punctuation' | 'unpaired-bracket' | 'unpaired-quote'
  message: string
  suggestion: null | string
}
type PunctuationReport = { issues: Array<PunctuationIssue>; clean: boolean }
type ManuscriptAssetRef = {
  assetId: string
  versionId: string
  name: string
  kind: 'image'
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}
type ManuscriptInsertion = {
  id: string
  asset: ManuscriptAssetRef
  atSeconds: number
  durationSeconds: number
  startFrame: number
  endFrame: number
  label: string
}
type ManuscriptSnapshot = {
  formatVersion: 1
  source: ManuscriptSource
  timeline: ManuscriptTimeline
  alignment: AlignmentState
  recognizedCues: Array<RecognizeCue>
  cues: Array<ManuscriptCue>
  punctuation: PunctuationReport
  insertions: Array<ManuscriptInsertion>
}
type InsertionPlanSegment = {
  kind: 'insertion'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  insertionId: string
  asset: ManuscriptAssetRef
  label: string
  atSeconds: number
  durationSeconds: number
}
type ManuscriptPlan = {
  fps: number
  frameCount: number
  durationSeconds: number
  segments: Array<InsertionPlanSegment | SourcePlanSegment>
}
type ManuscriptRevisionDetail = {
  revision: number
  summary: ManuscriptRevisionSummary
  snapshot: ManuscriptSnapshot
  plan: ManuscriptPlan
}
type ManuscriptState = {
  initialized: boolean
  currentRevision: null | number
  revisions: Array<ManuscriptRevisionSummary>
  active: null | ManuscriptRevisionDetail
}
type ManuscriptAnalysis = {
  mode: 'aligned' | 'mismatch' | 'transcribed'
  similarity: number
  corrections: Array<AlignmentCorrection>
  punctuation: PunctuationReport
  cues: Array<ManuscriptCue>
}
type ManuscriptTimelineInput = { fps: number; frameCount: number }
type CueInput = { id?: string; fromFrame: number; toFrame: number; text: string }
type AnalyzeManuscriptInput = {
  text: string
  timeline: ManuscriptTimelineInput
  recognizedCues: Array<CueInput>
}
type ManuscriptSourceInput = {
  format: string
  fileName: string
  byteSize: number
  parsedBy: string
  text: string
}
type FinalCueInput = { id: string; text: string }
type InsertionInput = {
  id?: string
  assetId: string
  versionId: string
  atSeconds: number
  durationSeconds?: number
  label?: string
}
type InitManuscriptInput = {
  manuscript: ManuscriptSourceInput
  timeline: ManuscriptTimelineInput
  recognizedCues: Array<CueInput>
  finalCues: Array<FinalCueInput>
  insertions: Array<InsertionInput>
}
type CompositionStaleSegment = {
  index: number
  composedVersionId: string
  composedVersionNumber: number
  activeVersionId: null | string
  activeVersionNumber: null | number
}
type JmFinalCompositionSource = {
  index: number
  versionId: string
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  hasAudio: boolean
}
type CompositionView = {
  compositionId: string
  versionNumber: number
  status: 'current' | 'historical'
  statusLabel: string
  isCurrent: boolean
  historicalReason: null | 'segment_changed' | 'superseded'
  historicalReasonLabel: null | string
  staleSegments: Array<CompositionStaleSegment>
  sourceSegments: Array<JmFinalCompositionSource>
  output: {
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
    versionId: string
    durationSeconds: number
    width: number
    height: number
    fps: number
    frameCount: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  asset: { assetId: string; linkId: string; name: string; category: string; purpose: string }
  archive: {
    archiveId: string
    itemId: string
    archiveKey: string
    archiveDate: string
    status: string
    manifestSha256: string
  }
  license: {
    provider: string
    materialAuthorized?: true
    watermarkMode?: 'preserve'
    officialWatermarkFree: boolean
    watermarkErase: boolean
    confirmedAt: string
  }
  createdAt: string
}
type JmCompositionPolicyView = {
  composition: {
    width: number
    height: number
    fps: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  billing: { submitsToJimeng: boolean; consumesCredits: boolean; note: string }
  license: {
    provider: string
    officialWatermarkFreeRequired: boolean
    preserveOriginalAllowed: true
    watermarkEraseDefault: boolean
    watermarkEraseEnabled: boolean
    note: string
  }
  limitations: Array<string>
}
type JmSegmentReviewBlocker = {
  segmentIndex: null | number
  code: 'missing_segments' | 'missing_video' | 'review_required' | 'reviewing'
  message: string
}
type FinalCompositionsSegmentView = {
  index: number
  activeVersionId: null | string
  versionNumber: null | number
  state: string
  fileName: null | string
  sha256: null | string
  byteSize: null | number
}
type JmReadGrantView = {
  url: string
  method: string
  expiresAt: string
  purpose: 'preview' | 'transfer'
  versionId: string
}
type JmFinalReadGrantInput = { purpose: 'preview' | 'transfer' }
