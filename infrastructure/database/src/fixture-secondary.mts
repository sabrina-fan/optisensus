import { editApprovalBatchRows } from './fixture-edit-approval.mts'
import { editRevisionBatchRows } from './fixture-edit-revision.mts'
import { projectHistoryBatchRows } from './fixture-project-history.mts'
import { jmBatchRows, type JmFixtureRows } from './fixture-jm.mts'

type Row = Record<string, unknown>

type SecondaryBusiness = JmFixtureRows & {
  observabilityRecords: Row[]
  assetDrafts: Row[]
  assetDraftVersions: Row[]
  assetDraftReferences: Row[]
  assetDraftRenderRequests: Row[]
  remakeReferences: Row[]
  remakeFrameBases: Row[]
  remakePlans: Row[]
  remakePlanVersions: Row[]
  remakeRuns: Row[]
  depthJobs: Row[]
  depthArtifacts: Row[]
  depthHoldOutbox: Row[]
  projectHandoffs: Row[]
  projectExports: Row[]
  projectExportItems: Row[]
  projectEditApprovalFlows: Row[]
  projectEditApprovalEvents: Row[]
  projectEditAnnotations: Row[]
  projectEditRevisions: Row[]
  projectEditPatches: Row[]
  projectEditApprovalCheckpoints: Row[]
  projectHistoryVersions: Row[]
  projectHistoryReferences: Row[]
  projectHistoryAccessGrants: Row[]
}

export function secondaryBatchRows(batch: { business: SecondaryBusiness }): Record<string, Row[]> {
  return {
    'business.observability_records': batch.business.observabilityRecords,
    'business.asset_drafts': batch.business.assetDrafts,
    'business.asset_draft_versions': batch.business.assetDraftVersions,
    'business.asset_draft_references': batch.business.assetDraftReferences,
    'business.asset_draft_render_requests': batch.business.assetDraftRenderRequests,
    'business.remake_references': batch.business.remakeReferences,
    'business.remake_frame_bases': batch.business.remakeFrameBases,
    'business.remake_plans': batch.business.remakePlans,
    'business.remake_plan_versions': batch.business.remakePlanVersions,
    'business.remake_runs': batch.business.remakeRuns,
    'business.depth_jobs': batch.business.depthJobs,
    'business.depth_artifacts': batch.business.depthArtifacts,
    'business.depth_hold_outbox': batch.business.depthHoldOutbox,
    'business.project_handoffs': batch.business.projectHandoffs,
    'business.project_exports': batch.business.projectExports,
    'business.project_export_items': batch.business.projectExportItems,
    ...jmBatchRows(batch.business),
    ...editApprovalBatchRows(batch.business),
    ...editRevisionBatchRows(batch.business),
    ...projectHistoryBatchRows(batch.business),
  }
}
