import { createHash } from 'node:crypto'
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

function hypitBatchRows(label: string) {
  return {
    'business.hypit_media_runs': [
      {
        id: 'media-' + label,
        workspaceId: 'ws-' + label,
        ownerNamespace: 'ns-' + label,
        userId: 'u-' + label,
        workbench: 'ic',
        canvasId: 'c-' + label,
        jobId: 'job-' + label,
        request: { action: 'cut' },
        requiredUnits: [],
        progress: { jobs: [], pages: [], failure: 'media_execution_failed' },
        state: 'failed',
        leaseToken: null,
        leaseUntil: null,
        expiresAt: new Date('2026-12-01T00:10:00Z'),
        createdAt: new Date('2026-12-01T00:00:00Z'),
        updatedAt: new Date('2026-12-01T00:01:00Z'),
      },
    ],
    'business.hypit_media_receipts': [
      { id: 'exec-' + label, runId: 'media-' + label, ordinal: 0, usageId: 'usage-' + label },
    ],
    'business.hypit_build_runs': [
      {
        id: 'hypit-' + label,
        workspaceId: 'ws-' + label,
        ownerNamespace: 'ns-' + label,
        projectId: 'p-' + label,
        userId: 'u-' + label,
        workbench: 'ic',
        canvasId: 'c-' + label,
        snapshotSha256: createHash('sha256').update('{}').digest('hex'),
        snapshot: {},
        state: 'cancelled',
        revision: 2,
        attempt: 0,
        requestKey: null,
        jobId: null,
        leaseToken: null,
        leaseUntil: null,
        proof: null,
        writeId: null,
        output: null,
        code: null,
        expiresAt: new Date('2026-12-01T00:10:00Z'),
        createdAt: new Date('2026-12-01T00:00:00Z'),
        updatedAt: new Date('2026-12-01T00:01:00Z'),
      },
    ],
  }
}

export function secondaryBatchRows(batch: {
  label: string
  business: SecondaryBusiness
}): Record<string, Row[]> {
  return {
    ...hypitBatchRows(batch.label),
    ...historyExample(batch.label),
    ...catalogExample(batch.label),
    ...nodeExample(batch.label),
    ...clipboardExample(batch.label),
    'business.project_create_intents': [
      {
        id: createHash('sha256')
          .update('create-project-' + batch.label)
          .digest('hex'),
        nameHash: createHash('sha256')
          .update('project-name-' + batch.label)
          .digest('hex'),
        projectId: 'project-' + batch.label + '-ic',
        createdAt: new Date('2026-12-01T00:00:00Z'),
      },
    ],
    'business.text_usage_orders': [textUsageExample(batch.label)],
    'business.image_order_bindings': [
      {
        id: createHash('sha256')
          .update('order-' + batch.label)
          .digest('hex'),
        requestDigest: createHash('sha256')
          .update('request-' + batch.label)
          .digest('hex'),
        metered: false,
        ready: false,
        invocationId: null,
        createdAt: new Date('2026-12-01T00:00:00Z'),
      },
    ],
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

function textUsageExample(label: string) {
  return {
    status: 'pending',
    costState: 'pending',
    invocationId: null,
    usageId: null,
    providerRequestId: null,
    totalTokens: null,
    calculatedCny: null,
    chargedCny: null,
    refundedCny: null,
    usage: null,
    completedAt: null,
    id: 'meter-' + label,
    keyDigest: createHash('sha256')
      .update('meter-' + label)
      .digest('hex'),
    workbench: 'ic',
    workspaceId: 'workspace-' + label,
    ownerNamespace: 'ns-' + label,
    projectId: '',
    userId: 'actor-' + label,
    purpose: 'text.generate',
    profileKey: 'fixture',
    model: 'text-fixture',
    configVersion: 1,
    requestDigest: 'b'.repeat(64),
    inputDigest: 'a'.repeat(64),
    createdAt: new Date('2026-12-30T04:00:00Z'),
    updatedAt: new Date('2026-12-30T04:00:00Z'),
  }
}

function catalogExample(label: string) {
  const entryId = 'entry-' + label
  const timestamp = '2026-01-01T00:00:00.000Z'
  const common = {
    userId: 'user-' + label,
    workspaceId: 'workspace-' + label,
    rights: { synthetic: true },
    status: 'active',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  const snapshot = { kind: 'text', title: '合成目录条目', content: '合成内容' }
  return {
    'business.asset_catalog_entries': [
      {
        ...common,
        ...snapshot,
        id: entryId,
        requestId: 'save-' + label,
        requestDigest: 'a'.repeat(64),
        workbench: 'ic',
        ownerNamespace: 'ic-' + label,
        category: null,
        assetVersionId: null,
        publicationId: null,
        source: { synthetic: true },
      },
    ],
    'business.asset_catalog_publications': [
      {
        ...common,
        id: 'publication-' + label,
        entryId,
        requestId: 'publish-' + label,
        requestDigest: 'b'.repeat(64),
        version: 'v1',
        snapshot,
        sourceDigest: 'c'.repeat(64),
        withdrawnAt: null,
      },
    ],
  }
}

function clipboardExample(label: string) {
  const scope = {
    workspaceId: 'workspace-' + label,
    ownerNamespace: 'ic-' + label,
    userId: 'user-' + label,
    workbench: 'ic',
  }
  const snapshotId = 'clipboard-' + label
  const targetCanvasId = 'canvas-copy-' + label
  const node = {
    id: 'source-text',
    type: 'text',
    title: '合成文本',
    position: { x: 100, y: 80 },
    width: 180,
    height: 120,
    ports: [],
    metadata: { status: 'idle', content: '剪贴板合成样例' },
    clipboard: { mediaKeys: [], unverifiable: false },
  }
  return {
    'business.canvas_clipboard_snapshots': [
      {
        ...scope,
        id: snapshotId,
        sourceCanvasId: 'canvas-' + label + '-ic',
        sourceVersion: 1,
        tokenHash: createHash('sha256').update(snapshotId).digest('hex'),
        payload: { schema: 'optisensus.canvas-clipboard/1', nodes: [node], edges: [], media: [] },
        createdAt: new Date('2026-12-01T00:00:00Z'),
        expiresAt: new Date('2026-12-02T00:00:00Z'),
        revokedAt: null,
      },
    ],
    'business.canvas_clipboard_pastes': [
      {
        ...scope,
        id: 'paste-' + label,
        snapshotId,
        targetCanvasId,
        idempotencyKey: 'clipboard-paste-' + label,
        requestDigest: createHash('sha256').update(targetCanvasId).digest('hex'),
        expectedVersion: 1,
        appliedVersion: 2,
        result: {
          canvas: { id: targetCanvasId, version: 2 },
          pasted: { nodeIds: ['copied-text'], edgeIds: [], pendingAssetNodeIds: [] },
          replayed: false,
        },
        createdAt: new Date('2026-12-01T00:01:00Z'),
      },
    ],
  }
}

function historyExample(label: string) {
  const historyId = 'gen-history-' + label
  const actorId = 'user-' + label
  const createdAt = new Date('2026-12-01T00:00:00Z')
  return {
    'business.generation_history': [
      {
        id: historyId,
        workspaceId: 'workspace-' + label,
        userId: actorId,
        ownerNamespace: 'ic-' + label,
        projectId: 'project-' + label + '-ic',
        kind: 'image',
        model: 'fixture',
        state: 'failed',
        outputs: [],
        pendingReview: false,
        version: 2,
        createdAt,
        hiddenAt: createdAt,
        trashedAt: null,
      },
    ],
    'business.generation_history_events': [
      {
        id: 'gen-event-' + label,
        historyId,
        actorId,
        action: 'hide',
        version: 2,
        createdAt,
      },
    ],
  }
}

function nodeExample(label: string) {
  return {
    'business.canvas_node_orders': [
      {
        id: 'node-order-' + label,
        workspaceId: 'workspace-' + label,
        ownerNamespace: 'ic-' + label,
        userId: 'user-' + label,
        projectId: 'project-' + label,
        canvasId: 'canvas-' + label,
        nodeId: 'source-1',
        kind: 'image',
        requestKey: 'request-' + label,
        sourceDigest: 'a'.repeat(64),
        sourceVersion: 1,
        snapshot: { prompt: '合成节点' },
        taskId: null,
        appliedVersion: null,
        appliedOutputs: [],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  }
}
