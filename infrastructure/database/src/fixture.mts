import { holdOutboxDefaults } from './fixture-hold-outbox.mts'
import { icPromptFixture } from './ic-prompt-fixture.mts'
import type { RuntimeDatabase } from './prisma.mts'
import { seedSyntheticRows } from './fixture-seeder.mts'
import { templateFixtureRows } from './fixture-templates.mts'
import { canvasFixtureRows } from './fixture-canvas.mts'
import { canvasAssistantBatchRows, canvasAssistantFixtureRows } from './fixture-canvas-assistant.mts'
import { agentEvaluationBatchRows, agentEvaluationFixtureRows } from './fixture-agent-evaluation.mts'
import { bookFixtureRows } from './fixture-books.mts'
import { importsFixtureRows } from './fixture-imports.mts'
import { deliveryFixtureRows } from './fixture-deliveries.mts'
import { taskFixtureRows } from './fixture-tasks.mts'
import { jmFixtureRows } from './fixture-jm.mts'
import { draftFixtureRows } from './fixture-drafts.mts'
import { libraryFixtureRows } from './fixture-library.mts'
import { galleryFixtureRows } from './fixture-gallery.mts'
import { promptFixtureRows } from './fixture-prompts.mts'
import { personalAssetFixtureRows } from './fixture-personal-assets.mts'
import { usageBatchRows, usageFixtureRows } from './fixture-usage.mts'
import {
  CREATED_AT,
  UPDATED_AT,
  authBatchRows,
  authFixtureRows,
  type AuthFixtureRows,
  type FixtureNames,
} from './fixture-auth.mts'
import { executorFixtureRows } from './fixture-executor.mts'
import { workflowFixtureRows } from './fixture-workflows.mts'
import { imageWorkflowBatchRows, imageWorkflowFixtureRows } from './fixture-image-workflows.mts'
import { editingFixtureRows } from './fixture-editing.mts'
import { remakeFixtureRows } from './fixture-remake.mts'
import { animationFixtureRows } from './fixture-animation.mts'
import { depthFixtureRows } from './fixture-depth.mts'
import { soundFixtureRows } from './fixture-sound.mts'
import { referenceBatchRows, referenceFixtureRows } from './fixture-reference.mts'
import { editApprovalFixtureRows } from './fixture-edit-approval.mts'
import { editRevisionFixtureRows } from './fixture-edit-revision.mts'
import { projectHistoryFixtureRows } from './fixture-project-history.mts'
import { scriptPairingBatchRows, scriptPairingFixtureRows } from './fixture-script-pairing.mts'
import { manuscriptFixtureRows } from './fixture-manuscript.mts'
import { scriptVideoBatchRows, scriptVideoFixtureRows } from './fixture-script-video.mts'
import { assertLabel, businessWorkspaceRows } from './fixture-workspace.mts'
import { popostBatchRows, popostFixtureRows } from './fixture-popost.mts'
import { secondaryBatchRows } from './fixture-secondary.mts'

type Row = Record<string, unknown>
type GeneratedFixtureRows = ReturnType<typeof templateFixtureRows> &
  ReturnType<typeof canvasFixtureRows> &
  ReturnType<typeof canvasAssistantFixtureRows> &
  ReturnType<typeof agentEvaluationFixtureRows> &
  ReturnType<typeof bookFixtureRows> &
  ReturnType<typeof importsFixtureRows> &
  ReturnType<typeof deliveryFixtureRows> &
  ReturnType<typeof taskFixtureRows> &
  ReturnType<typeof libraryFixtureRows> &
  ReturnType<typeof galleryFixtureRows> &
  ReturnType<typeof promptFixtureRows> &
  ReturnType<typeof personalAssetFixtureRows> &
  ReturnType<typeof usageFixtureRows> &
  ReturnType<typeof executorFixtureRows> &
  ReturnType<typeof jmFixtureRows> &
  ReturnType<typeof draftFixtureRows> &
  ReturnType<typeof workflowFixtureRows> &
  ReturnType<typeof imageWorkflowFixtureRows> &
  ReturnType<typeof editingFixtureRows> &
  ReturnType<typeof remakeFixtureRows> &
  ReturnType<typeof animationFixtureRows> &
  ReturnType<typeof depthFixtureRows> &
  ReturnType<typeof soundFixtureRows> &
  ReturnType<typeof referenceFixtureRows> &
  ReturnType<typeof editApprovalFixtureRows> &
  ReturnType<typeof editRevisionFixtureRows> &
  ReturnType<typeof projectHistoryFixtureRows> &
  ReturnType<typeof scriptPairingFixtureRows> &
  ReturnType<typeof manuscriptFixtureRows> &
  ReturnType<typeof scriptVideoFixtureRows> &
  ReturnType<typeof popostFixtureRows>

export type SyntheticBatch = {
  label: string
  names: FixtureNames
  auth: AuthFixtureRows
  business: {
    workspace: Row
    membership: Row
    invitation: Row
    entitlements: Row[]
    projects: Row[]
    assets: Row[]
    uploadIntents: Row[]
    versionLinks: Row[]
    references: Row[]
    holdOutbox: Row[]
    observabilityRecords: Row[]
    modelSelections: Row[]
    icSystemPrompts: Row[]
  } & GeneratedFixtureRows
}

const OWNER_NAMESPACE_PREFIX = 'synthetic-owner'

type BusinessSeed = {
  label: string
  names: SyntheticBatch['names']
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const seedBase = (seed: BusinessSeed, workbench: string) => ({
  workspaceId: seed.workspaceId,
  ownerNamespace: seed.ownerNamespace(workbench),
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
})

function seedEntitlement(seed: BusinessSeed, workbench: string): Row {
  return {
    id: `entitlement-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    workbench,
  }
}

function seedProject(seed: BusinessSeed, workbench: string): Row {
  return {
    id: `project-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    workbench,
    name: seed.names.project,
    version: 1,
  }
}

type AssetSeed = BusinessSeed & {
  platformVersionId: (workbench: string) => string
  uploadId: (workbench: string) => string
  versionLinkId: (workbench: string) => string
}

function seedAsset(seed: AssetSeed, workbench: string): Row {
  return {
    id: `asset-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    projectId: `project-${seed.label}-${workbench}`,
    name: seed.names.asset,
    category: 'image',
    purpose: 'reference',
    status: 'active',
    currentVersionLinkId: seed.versionLinkId(workbench),
  }
}

function seedUploadIntent(seed: AssetSeed, workbench: string): Row {
  return {
    id: seed.uploadId(workbench),
    ...seedBase(seed, workbench),
    projectId: `project-${seed.label}-${workbench}`,
    workbench,
    createdByUserId: `user-${seed.label}`,
    fileName: `${seed.names.asset}.png`,
    contentType: 'image/png',
    byteSize: BigInt(24),
    status: 'registered',
    assetId: `asset-${seed.label}-${workbench}`,
    platformVersionId: seed.platformVersionId(workbench),
  }
}

function seedVersionLink(seed: AssetSeed, workbench: string, index: number): Row {
  return {
    id: seed.versionLinkId(workbench),
    assetId: `asset-${seed.label}-${workbench}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace(workbench),
    platformVersionId: seed.platformVersionId(workbench),
    platformUploadId: seed.uploadId(workbench),
    sha256: (workbench === 'ic' ? '1' : '2').repeat(64),
    byteSize: BigInt(24),
    contentType: 'image/png',
    fileName: `${seed.names.asset}.png`,
    versionNumber: index,
    createdAt: CREATED_AT,
  }
}

function seedReference(seed: AssetSeed, workbench: string): Row {
  return {
    id: `asset-ref-${seed.label}-${workbench}`,
    assetId: `asset-${seed.label}-${workbench}`,
    versionLinkId: seed.versionLinkId(workbench),
    platformVersionId: seed.platformVersionId(workbench),
    projectId: `project-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    holderId: `ref:asset-ref-${seed.label}-${workbench}`,
    state: 'active',
  }
}

function seedHoldOutbox(seed: AssetSeed): Row {
  return {
    id: `asset-outbox-${seed.label}-ic`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    platformVersionId: seed.platformVersionId('ic'),
    holderId: `asset:asset-${seed.label}-ic`,
    operation: 'release',
    status: 'pending',
    attempts: 0,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: null,
    ...holdOutboxDefaults,
  }
}

function observabilityRecordRow(seed: AssetSeed): Row {
  const taskId = `task-${seed.label}-ic-node`
  return {
    id: `obs-${seed.label}-ic-1`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    traceId: `trace-${seed.label}-fixture`,
    category: 'audit',
    action: 'create_task',
    outcome: 'ok',
    actorId: `user-${seed.label}`,
    resourceType: 'task',
    resourceId: taskId,
    resourceVersion: 1,
    requestDigest: '6'.repeat(64),
    resultSummary: { status: 'ready' },
    errorCode: null,
    durationMs: 1,
    createdAt: CREATED_AT,
  }
}

function seedModelSelection(seed: AssetSeed): Row {
  return {
    id: `model-selection-${seed.label}-ic-text`,
    ...seedBase(seed, 'ic'),
    workbench: 'ic',
    purpose: 'text.generate',
    profileKey: 'text-default',
    defaultParametersJson: '{}',
    updatedByUserId: `user-${seed.label}`,
  }
}

function businessRows(label: string, names: SyntheticBatch['names']): SyntheticBatch['business'] {
  const workspaceId = `workspace-${label}`
  const ownerNamespace = (workbench: string): string => `${OWNER_NAMESPACE_PREFIX}-${label}-${workbench}`
  const seed: AssetSeed = {
    label,
    names,
    workspaceId,
    ownerNamespace,
    platformVersionId: (workbench) => `av-${label}-${workbench}-1`,
    uploadId: (workbench) => `upl-${label}-${workbench}-1`,
    versionLinkId: (workbench) => `asset-version-${label}-${workbench}-1`,
  }
  return {
    ...businessWorkspaceRows(label, names.organization),
    entitlements: ['ic', 'cy', 'jm'].map((workbench) => seedEntitlement(seed, workbench)),
    projects: ['ic', 'cy'].map((workbench) => seedProject(seed, workbench)),
    assets: ['ic', 'cy'].map((workbench) => seedAsset(seed, workbench)),
    uploadIntents: ['ic', 'cy'].map((workbench) => seedUploadIntent(seed, workbench)),
    versionLinks: ['ic', 'cy'].map((workbench) => seedVersionLink(seed, workbench, 1)),
    references: ['ic', 'cy'].map((workbench) => seedReference(seed, workbench)),
    holdOutbox: [seedHoldOutbox(seed)],
    ...templateFixtureRows(seed),
    ...canvasFixtureRows(seed),
    ...canvasAssistantFixtureRows(seed),
    ...agentEvaluationFixtureRows(seed),
    ...bookFixtureRows(seed),
    ...importsFixtureRows(seed),
    ...deliveryFixtureRows(seed),
    ...taskFixtureRows(seed),
    ...libraryFixtureRows(seed),
    ...galleryFixtureRows(seed),
    ...promptFixtureRows(seed),
    ...personalAssetFixtureRows(seed),
    ...usageFixtureRows(seed),
    ...executorFixtureRows(seed),
    ...draftFixtureRows(seed),
    ...jmFixtureRows(seed),
    ...workflowFixtureRows(seed),
    ...imageWorkflowFixtureRows(seed),
    ...editingFixtureRows(seed),
    ...remakeFixtureRows(seed),
    ...animationFixtureRows(seed),
    ...depthFixtureRows(seed),
    ...soundFixtureRows(seed),
    ...referenceFixtureRows(seed),
    ...editApprovalFixtureRows(seed),
    ...editRevisionFixtureRows(seed),
    ...projectHistoryFixtureRows(seed),
    ...scriptPairingFixtureRows(seed),
    ...manuscriptFixtureRows(seed),
    ...scriptVideoFixtureRows(seed),
    ...popostFixtureRows(seed),
    observabilityRecords: [observabilityRecordRow(seed)],
    modelSelections: [seedModelSelection(seed)],
    icSystemPrompts: [icPromptFixture(seed.label, seedBase(seed, 'ic'))],
  }
}

export function syntheticBatch(label: string): SyntheticBatch {
  assertLabel(label)
  const names = {
    user: '测试用户',
    organization: '合成工作空间',
    project: '同名合成项目',
    asset: '同名合成素材',
  }
  return {
    label,
    names,
    auth: authFixtureRows(label, names),
    business: businessRows(label, names),
  }
}

function workspaceBatchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    ...authBatchRows(batch.auth),
    'business.workspaces': [batch.business.workspace],
    'business.memberships': [batch.business.membership],
    'business.invitations': [batch.business.invitation],
    'business.workbench_entitlements': batch.business.entitlements,
    'business.projects': batch.business.projects,
    'business.assets': batch.business.assets,
    'business.asset_upload_intents': batch.business.uploadIntents,
    'business.asset_version_links': batch.business.versionLinks,
    'business.asset_references': batch.business.references,
    'business.asset_hold_outbox': batch.business.holdOutbox,
    'business.templates': batch.business.templates,
    'business.template_versions': batch.business.templateVersions,
    'business.canvas_projects': batch.business.canvasProjects,
    ...canvasAssistantBatchRows(batch.business),
    ...agentEvaluationBatchRows(batch.business),
    'business.books': batch.business.books,
    'business.book_pages': batch.business.bookPages,
    'business.book_page_images': batch.business.bookPageImages,
    'business.book_studio_states': batch.business.bookStudioStates,
    'business.book_creation_runs': batch.business.bookCreationRuns,
    'business.book_creation_batches': batch.business.bookCreationBatches,
    'business.import_preflights': batch.business.importPreflights,
    'business.project_imports': batch.business.projectImports,
    'business.bundle_batches': batch.business.bundleBatches,
    'business.bundle_entries': batch.business.bundleEntries,
    'business.bundle_copies': batch.business.bundleCopies,
    'business.library_items': batch.business.libraryItems,
    'business.library_jobs': batch.business.libraryJobs,
    'business.delivery_archives': batch.business.deliveryArchives,
    'business.delivery_items': batch.business.deliveryItems,
    'business.delivery_download_grants': batch.business.deliveryDownloadGrants,
    'business.ic_system_prompts': batch.business.icSystemPrompts,
    'business.workbench_model_selections': batch.business.modelSelections,
  }
}

function productionBatchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    'business.business_tasks': batch.business.businessTasks,
    'business.business_task_intents': batch.business.businessTaskIntents,
    'business.business_task_outbox': batch.business.businessTaskOutbox,
    'business.business_task_events': batch.business.businessTaskEvents,
    'business.workflows': batch.business.workflows,
    'business.workflow_versions': batch.business.workflowVersions,
    'business.workflow_runs': batch.business.workflowRuns,
    'business.workflow_step_runs': batch.business.workflowStepRuns,
    ...imageWorkflowBatchRows(batch.business),
    'business.project_editing_revisions': batch.business.projectEditingRevisions,
    'business.project_pause_trim_analyses': batch.business.projectPauseTrimAnalyses,
    'business.project_animation_snapshots': batch.business.projectAnimationSnapshots,
    'business.project_animation_renders': batch.business.projectAnimationRenders,
    'business.project_sound_revisions': batch.business.projectSoundRevisions,
    'business.project_sound_exports': batch.business.projectSoundExports,
    ...referenceBatchRows(batch.business),
    ...scriptPairingBatchRows(batch.business),
    'business.project_manuscript_revisions': batch.business.projectManuscriptRevisions,
    'business.executor_jobs': batch.business.executorJobs,
    ...usageBatchRows(batch.business),
    'business.gallery_entries': batch.business.galleryEntries,
    'business.gallery_history_clips': batch.business.galleryHistoryClips,
    'business.gallery_tasks': batch.business.galleryTasks,
    'business.gallery_task_items': batch.business.galleryTaskItems,
    'business.prompt_categories': batch.business.promptCategories,
    'business.prompt_entries': batch.business.promptEntries,
    'business.prompt_generation_snapshots': batch.business.promptGenerationSnapshots,
    'business.personal_assets': batch.business.personalAssets,
    'business.personal_asset_versions': batch.business.personalAssetVersions,
    'business.personal_asset_references': batch.business.personalAssetReferences,
    'business.personal_asset_sync_states': batch.business.personalAssetSyncStates,
    ...scriptVideoBatchRows(batch.business),
    ...popostBatchRows(batch.business),
  }
}

function primaryBatchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    ...workspaceBatchRows(batch),
    ...productionBatchRows(batch),
  }
}

export function batchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    ...primaryBatchRows(batch),
    ...secondaryBatchRows(batch),
  }
}

export async function seedSyntheticBatch(db: RuntimeDatabase, batch: SyntheticBatch): Promise<void> {
  await seedSyntheticRows(db, batchRows(batch))
}
