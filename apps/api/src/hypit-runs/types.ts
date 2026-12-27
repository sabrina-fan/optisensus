import type { BuildProof } from '../hypit/build.js'
import type { PrivatePlan } from '../hypit/private-build.js'
import type { AssistantScope } from '../canvas-assistant/types.js'

export type Scope = AssistantScope & { projectId: string }
export type SourceRequest = {
  canvasId: string
  expectedVersion: number
  proposalTurnKey: string
  images: { name: string; nodeId: string }[]
}
export type Snapshot = {
  source: SourceRequest
  grantId: string
  revision: number
  files: Record<string, string>
  entryFile: string
  inputs: {
    name: string
    nodeId: string
    assetId: string
    versionId: string
    sha256: string
    bytes: number
    mimeType: string
  }[]
  plan: PrivatePlan
  license: 'internal-synthetic' | 'unapproved'
  price: 'internal-no-charge' | 'unknown'
  image: string
}
type Output = { assetId: string; versionId: string; sha256: string; bytes: number; fileName: string }
export type State =
  | 'prepared'
  | 'queued'
  | 'running'
  | 'built'
  | 'publishing'
  | 'cancel_requested'
  | 'cancelled'
  | 'failed'
  | 'reconcile_required'
  | 'succeeded'
export type Run = Scope & {
  id: string
  canvasId: string
  snapshot: Snapshot
  snapshotSha256: string
  revision: number
  attempt: number
  state: State
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
  jobId: string | null
  requestKey: string | null
  leaseToken: string | null
  leaseUntil: Date | null
  proof: BuildProof | null
  writeId: string | null
  output: Output | null
  code: string | null
}
export function scopeOf({ workspaceId, ownerNamespace, projectId, userId }: Scope): Scope {
  return { workspaceId, ownerNamespace, workbench: 'ic', userId, projectId }
}
