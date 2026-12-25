import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('.js') && specifier.startsWith('.') && context.parentURL?.includes('/apps/api/')) {
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})

const [draftOps, restartPolicy, roundViews, appearanceHelpers, editScriptExport] = await Promise.all([
  import('../../../apps/api/src/jm/editor-draft.ops.ts'),
  import('../../../apps/api/src/jm/restart-policy.ts'),
  import('../../../apps/api/src/jm/round-views.ts'),
  import('../../../apps/api/src/jm/appearance-copy-helpers.ts'),
  import('../../../apps/api/src/jm/edit-script.export.ts'),
])

const scope = {
  workspaceId: 'ws_sample',
  ownerNamespace: 'ns_sample',
  workbench: 'jm',
  projectId: 'prj_sample',
} as const
const context = { userId: 'usr_sample', scope }
const now = new Date('2026-12-30T16:00:00.000Z')

function sampleSegments() {
  return [
    {
      index: 1,
      text: '第一段台词',
      duration: 6,
      status: 'complete',
      cost: 60,
      file: '第一段.mp4',
      prompt_override: '手改提示词',
    },
    { index: 2, text: '第二段台词', duration: 5, status: 'draft', cost: 0, file: null },
  ]
}

function sampleTask() {
  return {
    id: 'jmt_sample',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'jm',
    projectId: scope.projectId,
    name: '历史轮次合成任务',
    kind: 'tour',
    script: '第一段。第二段。',
    scene: '客厅',
    speed: 4,
    budget: 600,
    spent: 120,
    segments: sampleSegments(),
    durationSource: 'manual',
    expectedSeconds: 11,
    timing: null,
    paceProfile: null,
    paceAnalysis: null,
    tourSettings: null,
    shootingMode: 'tripod',
    wardrobe: '米白西装',
    tailFrameState: null,
    generationState: null,
    promptHistory: [
      {
        version: 4,
        segmentIndex: 1,
        previousOverride: null,
        previousPrompt: '旧提示',
        nextOverride: '手改提示词',
        reason: 'edit',
        actorUserId: 'usr_sample',
        at: '2026-12-30T15:00:00.000Z',
      },
    ],
    budgetRequests: [],
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    createdByUserId: 'usr_sample',
    version: 4,
    roundNumber: 1,
    roundKey: 'r1',
    createdAt: '2026-12-30T14:00:00.000Z',
    updatedAt: '2026-12-30T15:00:00.000Z',
  }
}

function sampleMedia() {
  return [
    {
      id: 'jmtm_1',
      taskId: 'jmt_sample',
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'jm',
      projectId: scope.projectId,
      role: 'person',
      sourceLibraryId: 'jml_1',
      sourceLibraryName: '人物库',
      sourceLibraryRevision: 2,
      platformVersionId: 'av_secret_person',
      holderId: 'hold_secret',
      fileName: '人物.mp4',
      contentType: 'video/mp4',
      byteSize: 1200,
      sha256: '1'.repeat(64),
      createdAt: '2026-12-30T14:00:00.000Z',
      updatedAt: '2026-12-30T14:00:00.000Z',
    },
  ]
}

function sampleReference() {
  return {
    id: 'jmr_ref',
    taskId: 'jmt_sample',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'jm',
    projectId: scope.projectId,
    role: 'product',
    revision: 1,
    status: 'active',
    source: {
      kind: 'upload',
      platformVersionId: 'av_secret_source',
      sha256: '2'.repeat(64),
      byteSize: 300,
      contentType: 'image/png',
      fileName: '产品.png',
      width: 400,
      height: 400,
    },
    processed: {
      kind: 'image',
      platformVersionId: 'av_secret_processed',
      sha256: '3'.repeat(64),
      byteSize: 280,
      contentType: 'image/png',
      fileName: '产品处理.png',
      width: 400,
      height: 400,
      holderId: 'hold_secret',
      audio: null,
      version: 'crop-v1',
      crop: { x: 1, y: 1, width: 200, height: 200 },
      trim: null,
    },
    history: [
      {
        event: 'bound',
        revision: 1,
        platformVersionId: 'av_secret_processed',
        at: '2026-12-30T14:30:00.000Z',
      },
    ],
    createdByUserId: 'usr_sample',
    updatedByUserId: 'usr_sample',
    createdAt: '2026-12-30T14:30:00.000Z',
    updatedAt: '2026-12-30T14:30:00.000Z',
  }
}

function sampleRound() {
  return {
    id: 'jmrnt_1',
    taskId: 'jmt_sample',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'jm',
    projectId: scope.projectId,
    roundNumber: 1,
    roundKey: 'r1',
    name: '第一轮',
    status: 'complete',
    archivedAt: '2026-12-30T15:30:00.000Z',
    budget: 600,
    spent: 120,
    authorized: true,
    output: {
      composition_id: 'jmc_1',
      version_number: 1,
      file_name: '成片.mp4',
      content_type: 'video/mp4',
      byte_size: 900,
      sha256: '4'.repeat(64),
      platform_version_id: 'av_secret_output',
      holder_id: 'hold_secret',
      created_at: '2026-12-30T15:20:00.000Z',
    },
    snapshot: {
      segments: [
        { index: 1, text: '第一段台词', duration: 6, status: 'complete', cost: 60, file: '第一段.mp4' },
        { index: 2, text: '第二段台词', duration: 5, status: 'draft', cost: 0, file: null },
      ],
    },
    requestKey: 'rk_round_1',
    createdByUserId: 'usr_sample',
    createdAt: '2026-12-30T14:00:00.000Z',
    updatedAt: '2026-12-30T15:30:00.000Z',
  }
}

function sampleStore() {
  const task = sampleTask()
  return {
    taskById: async () => task,
    draftByCheckpoint: async () => null,
    draftForTask: async () => ({
      id: 'jmd_latest',
      taskId: task.id,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'jm',
      projectId: scope.projectId,
      roundKey: 'r1',
      version: 1,
      baseline: 'base-v2',
      snapshot: { script: '新稿' },
      pending: true,
      editedAt: 2000,
      checkpoint: 'cp-2',
      savedAt: '2026-12-30T16:00:00.000Z',
      createdByUserId: 'usr_sample',
      createdAt: '2026-12-30T15:30:00.000Z',
      updatedAt: '2026-12-30T16:00:00.000Z',
    }),
    taskMediaFor: async () => sampleMedia(),
    taskReferences: async () => [sampleReference()],
    roundsForTask: async () => [sampleRound()],
  }
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return error instanceof Error ? error.message : String(error)
}

async function runDraftCase(kind: string, input: Record<string, unknown>): Promise<unknown> {
  if (kind === 'draft_parse') return draftOps.parseSaveDraftBody(input.body)
  const deps = { store: sampleStore(), now: () => now } as never
  const draftInput = input.draft as Parameters<typeof draftOps.saveDraft>[3]
  if (kind === 'draft_conflict') return draftOps.saveDraft(deps, context, 'jmt_sample', draftInput)
  if (kind === 'draft_mismatch') {
    try {
      await draftOps.saveDraft(deps, context, 'jmt_sample', draftInput)
      return { saved: true }
    } catch (error) {
      return { error: errorCode(error) }
    }
  }
  throw new Error(`UNKNOWN_CASE_KIND:${kind}`)
}

function runRestartCase(kind: string, input: Record<string, unknown>): unknown {
  if (kind === 'restart_guard') return restartPolicy.parseRestartBody(input.body)
  if (kind === 'round_grant') return restartPolicy.parseRoundReadGrantBody(input.body)
  if (kind === 'round_history') return roundViews.roundHistoryView(sampleRound() as never)
  throw new Error(`UNKNOWN_CASE_KIND:${kind}`)
}

function runCopyCase(kind: string, input: Record<string, unknown>): unknown {
  if (kind === 'copy_guard') {
    try {
      appearanceHelpers.assertCopyAllowed(
        { ...sampleTask(), kind: 'narration' } as never,
        input.copy as never,
      )
      return { allowed: true }
    } catch (error) {
      return { error: errorCode(error) }
    }
  }
  if (kind === 'copy_segments') {
    const copied = appearanceHelpers.copySegmentsOf(
      input.task as never,
      input.copy as never,
      input.style as never,
      new Set(input.skipped as ('person' | 'product' | 'wardrobe')[]),
    )
    return copied.map((segment) => ({
      index: segment.index,
      status: segment.status,
      cost: segment.cost,
      file: segment.file,
      hasPromptOverride: Object.hasOwn(segment, 'prompt_override'),
      promptCleared: segment.prompt !== '旧提示',
      outfitMode: (segment.tour as Record<string, unknown> | undefined)?.outfit_mode ?? null,
      outfitCustom: (segment.tour as Record<string, unknown> | undefined)?.outfit_custom ?? null,
      referenceDependencies: segment.reference_dependencies ?? null,
    }))
  }
  throw new Error(`UNKNOWN_CASE_KIND:${kind}`)
}

async function runExportCase(): Promise<unknown> {
  const outcome = await editScriptExport.buildEditScriptExport(
    { store: sampleStore(), now: () => now } as never,
    context,
    'jmt_sample',
  )
  const raw = JSON.stringify(outcome.export)
  const forbidden = [
    'platform_version_id',
    'holder_id',
    'ownerNamespace',
    'workspaceId',
    'createdByUserId',
    'actorUserId',
    'credentialAlias',
  ]
  return {
    schemaVersion: outcome.schemaVersion,
    fileName: outcome.fileName,
    export: {
      schema_version: outcome.export.schema_version,
      exported_at: outcome.export.exported_at,
      task_id: outcome.export.task_id,
      task_version: outcome.export.task_version,
      round: outcome.export.round,
      task_name: outcome.export.task_name,
      budget_summary: outcome.export.budget_summary,
      planned_segments: (outcome.export.planned_segments as Record<string, unknown>[]).map((segment) => ({
        index: segment.index,
        text: segment.text,
        duration: segment.duration,
        prompt_override: segment.prompt_override,
        is_custom: segment.is_custom,
      })),
      prompt_history: (outcome.export.prompts as { history: unknown }).history,
      references: (outcome.export.references as Record<string, unknown>[]).map((reference) => ({
        role: reference.role,
        revision: reference.revision,
        status: reference.status,
        sha256: reference.sha256,
      })),
      media: outcome.export.media,
      history: (outcome.export.history as Record<string, unknown>[]).map((round) => ({
        round_number: round.round_number,
        round_key: round.round_key,
        budget: round.budget,
        spent: round.spent,
        authorized: round.authorized,
        downloads: round.downloads,
      })),
      forbiddenFound: forbidden.filter((key) => raw.includes(key)),
    },
  }
}

async function runCase(input: Record<string, unknown>): Promise<unknown> {
  const kind = String(input.kind)
  if (kind.startsWith('draft_')) return runDraftCase(kind, input)
  if (kind === 'restart_guard' || kind.startsWith('round_')) return runRestartCase(kind, input)
  if (kind.startsWith('copy_')) return runCopyCase(kind, input)
  if (kind === 'edit_export') return runExportCase()
  throw new Error(`UNKNOWN_CASE_KIND:${kind}`)
}

const inputs = JSON.parse(readFileSync(0, 'utf8')) as Record<string, unknown>[]
const results = []
for (const item of inputs) {
  try {
    results.push({ value: await runCase(item) })
  } catch (error) {
    results.push({ error: errorCode(error) })
  }
}
console.log(JSON.stringify(results))
