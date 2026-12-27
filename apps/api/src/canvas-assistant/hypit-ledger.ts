export type MediaKey = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  userId: string
  canvasId: string
  jobId: string
}
export type MediaOrder = MediaKey & {
  projectId: string
  expectedVersion: number
  grantId: string
  grantRevision: number
  profileKey: string
  nodeId: string
  assetId: string
  versionId: string
  sha256: string
  byteSize: number
  action: 'cut' | 'tiles'
  fingerprint: string
  maxJobs: number
  maxPages: number
}
export type Stamp = { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
export type Mark = { frameNumber: number; pts: number; endPts: number }
export type Artifact = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: 'video/mp4' | 'image/jpeg'
  width: number
  height: number
}
export type BudgetUnit = 'compute_ms' | 'provider_fee_micros'
export type Step = {
  key: string
  point?: Stamp
  executionId?: string
  usageId?: string
  usage?: { state: string; quantity: number; measured?: Partial<Record<BudgetUnit, number>> }
  status?: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  writeId?: string
  hit?: Mark
  image?: Artifact
}
export type Page = Artifact & { indexes: number[] }
export type Progress = {
  jobs: Step[]
  pages: Page[]
  clock?: {
    firstPts: number
    durationPts: number
    timeBaseNumerator: number
    timeBaseDenominator: number
    endConfirmed: boolean
  }
  truncated?: boolean
  duration?: { durationPts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  failure?: string
}
export type MediaRun = { order: MediaOrder; state: 'running' | 'succeeded' | 'failed'; progress: Progress }
export type Lease = { key: MediaKey; fence: string }
export interface HypitLedger {
  claim(
    order: MediaOrder,
  ): Promise<
    | { kind: 'leased'; lease: Lease; progress: Progress; requiredUnits?: BudgetUnit[] }
    | { kind: 'done'; run: MediaRun }
    | { kind: 'busy' | 'blocked' | 'conflict' }
  >
  save(lease: Lease, progress: Progress, state: 'running' | 'pending' | 'succeeded' | 'failed'): Promise<void>
  read(key: MediaKey): Promise<MediaRun | null>
}
