type Row = Record<string, unknown>

type EditRevisionSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const SNAPSHOT_DIGEST = '3'.repeat(64)
const TEMPLATE_HASH = '4'.repeat(64)
const ASSET_SHA = '5'.repeat(64)

function scopeColumns(seed: EditRevisionSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
}

function flowId(seed: EditRevisionSeed): string {
  return `project-edit-approval-${seed.label}-cy-flow-0`
}

function revisionRow(seed: EditRevisionSeed): Row {
  return {
    id: `project-edit-revision-${seed.label}-cy-rev-1`,
    ...scopeColumns(seed),
    editFlowId: flowId(seed),
    revision: 1,
    parentRevision: null,
    action: 'initial',
    sourcePatchId: null,
    restoredFromRevision: null,
    flowVersion: 1,
    animationSnapshotId: `project-animation-${seed.label}-cy-0`,
    animationSnapshotDigest: SNAPSHOT_DIGEST,
    templateId: `tpl-${seed.label}-cy-0`,
    templateVersion: 1,
    templateSnapshotHash: TEMPLATE_HASH,
    assetId: `asset-${seed.label}-cy-0`,
    assetVersionId: `ver-${seed.label}-cy-0`,
    assetSha256: ASSET_SHA,
    assetFileName: 'seed.png',
    recipeJson: {
      title: '合成动画标题',
      effect: 'motion-bar',
      fontFamily: 'Noto Sans CJK SC',
      audioMode: 'silent',
      timeline: { width: 320, height: 180, fps: 10, frames: 5, durationSeconds: 0.5 },
      inputAsset: {
        assetId: `asset-${seed.label}-cy-0`,
        versionId: `ver-${seed.label}-cy-0`,
        fileName: 'seed.png',
        sha256: ASSET_SHA,
        byteSize: 128,
        contentType: 'image/png',
      },
    },
    summary: '初始合成修订',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function annotationRow(seed: EditRevisionSeed): Row {
  return {
    id: `project-edit-annotation-${seed.label}-cy-ann-0`,
    ...scopeColumns(seed),
    editFlowId: flowId(seed),
    targetRevision: 1,
    targetFlowVersion: 1,
    targetSnapshotId: `project-animation-${seed.label}-cy-0`,
    targetSnapshotDigest: SNAPSHOT_DIGEST,
    body: '请核对首帧亮度 [cy-frame seq=1 seconds=0.042 version=ver-seed]',
    attachmentsJson: [
      {
        id: 'att-seed-1',
        kind: 'frame_job',
        frameJobId: `task-seed-${seed.label}`,
        sequence: 1,
        seconds: '0.04166',
        savedSeconds: '0.042',
        versionId: 'ver-seed',
        fileName: 'seed.mp4',
        marker: '[cy-frame seq=1 seconds=0.042 version=ver-seed]',
        label: '0.04s · seed.mp4',
        contentType: 'image/jpeg',
        byteSize: 1024,
        width: 1280,
        height: 720,
        sha256: ASSET_SHA,
        isHistorical: true,
      },
    ],
    historicalOnly: true,
    conflictResolution: null,
    status: 'active',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedByUserId: `user-${seed.label}`,
    updatedAt: CREATED_AT,
  }
}

function patchInvocationFixture(label: string): Row {
  return {
    status: 'succeeded',
    invocationId: `inv-seed-${label}`,
    purpose: 'recipe.patch',
    profileKey: 'recipe-patch-default',
    configVersion: 1,
    provider: 'http',
    modelId: 'vendor-recipe-patch-v1',
    parameters: {},
    inputDigest: SNAPSHOT_DIGEST,
    providerRequestId: `req-seed-${label}`,
    usage: { inputTokens: 10, outputTokens: 8, totalTokens: 18 },
    error: null,
    replayed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    completedAt: CREATED_AT,
  }
}

function patchRow(seed: EditRevisionSeed): Row {
  return {
    id: `project-edit-patch-${seed.label}-cy-patch-0`,
    ...scopeColumns(seed),
    editFlowId: flowId(seed),
    baseRevision: 1,
    baseFlowVersion: 1,
    baseSnapshotId: `project-animation-${seed.label}-cy-0`,
    baseSnapshotDigest: SNAPSHOT_DIGEST,
    templateId: `tpl-${seed.label}-cy-0`,
    templateVersion: 1,
    templateSnapshotHash: TEMPLATE_HASH,
    prompt: '将标题改为合成修订预览',
    annotationIdsJson: [`project-edit-annotation-${seed.label}-cy-ann-0`],
    idempotencyKey: `idem-seed-${seed.label}`,
    modelProfileKey: 'recipe-patch-default',
    modelInvocationJson: patchInvocationFixture(seed.label),
    operationsJson: [{ op: 'set_title', value: '合成修订预览' }],
    diffJson: [{ field: 'title', label: '标题', before: '合成动画标题', after: '合成修订预览' }],
    previewSnapshotJson: {
      title: '合成修订预览',
      output: { width: 320, height: 180, fps: 10, frames: 5 },
      asset: {
        assetId: `asset-${seed.label}-cy-0`,
        versionId: `ver-${seed.label}-cy-0`,
        fileName: 'seed.png',
        sha256: ASSET_SHA,
        byteSize: 128,
        contentType: 'image/png',
      },
      previewDigest: SNAPSHOT_DIGEST,
    },
    summary: '合成标题补丁预览',
    status: 'preview',
    decisionReason: null,
    appliedRevision: null,
    appliedFlowVersion: null,
    appliedSnapshotId: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    decidedByUserId: null,
    decidedAt: null,
    updatedAt: CREATED_AT,
  }
}

export function editRevisionFixtureRows(seed: EditRevisionSeed): {
  projectEditAnnotations: Row[]
  projectEditRevisions: Row[]
  projectEditPatches: Row[]
} {
  return {
    projectEditAnnotations: [annotationRow(seed)],
    projectEditRevisions: [revisionRow(seed)],
    projectEditPatches: [patchRow(seed)],
  }
}

export function editRevisionBatchRows(business: {
  projectEditAnnotations: Row[]
  projectEditRevisions: Row[]
  projectEditPatches: Row[]
}): Record<string, Row[]> {
  return {
    'business.project_edit_annotations': business.projectEditAnnotations,
    'business.project_edit_revisions': business.projectEditRevisions,
    'business.project_edit_patches': business.projectEditPatches,
  }
}
