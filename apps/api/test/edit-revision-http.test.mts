import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  approveStage,
  createEditFixture,
  createLayoutFlow,
  editOf,
} from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { seedCompletedFrameJob } from './support/edit-revision-frame-seed.mts'
import { revReq, runAuthzIsolationChecks, seedPatchProfiles } from './support/edit-revision-http-flow.mts'
import { runAnnotationAndRemoveChecks } from './support/edit-revision-http-annotations.mts'
import {
  runApplyAndConflictChecks,
  runShellAndPatchIdempotencyChecks,
} from './support/edit-revision-http-patches.mts'
import { runRound2ReplaceAndUndoChecks } from './support/edit-revision-http-round2.mts'

function contextOf(env: ApiHttpTestEnvironment): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

async function seedAndVerifyWorkspace(env: ApiHttpTestEnvironment) {
  const ctx = contextOf(env)
  const fixture = await createEditFixture(ctx, 'cy007-main')
  const { target, snapshot, proposalId } = fixture
  assert.ok(env.modelsSimulator)
  seedPatchProfiles(env.modelsSimulator, target.group.namespace)
  const frameJobId = await seedCompletedFrameJob(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!, {
    workspaceId: target.group.workspaceId,
    ownerNamespace: target.group.namespace,
    projectId: target.project.id,
    userId: target.group.account.userId,
    assetId: 'ast-video-seed',
    versionId: 'video-hist-v1',
    fileName: 'seed-v1.mp4',
    marker: 'SEED-V1',
    mappingVersion: 'seed-mapping-v1',
    intentPrefix: 'seed-fj',
  })
  const { editId } = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const approvedShots = editOf(
    await approveStage(ctx, target, editId, { stage: 'screenshots', version: 1, slot: 'B' }),
  )
  const approvedFinal = editOf(
    await approveStage(ctx, target, editId, { stage: 'sample', version: approvedShots.version }),
  )
  assert.equal(approvedFinal.stage, 'final')
  const ws1 = await revReq(ctx, target, editId, '/revisions')
  assert.equal(ws1.status, 200, ws1.text)
  const ws1Data = (
    ws1.body as {
      workspace: {
        currentRevision: { revision: number; flowVersion: number }
        completedFrameJobs: { jobId: string }[]
        modelProfiles: { profileKey: string }[]
      }
    }
  ).workspace
  assert.equal(ws1Data.currentRevision.revision, 1)
  assert.equal(ws1Data.currentRevision.flowVersion, 3)
  assert.ok(ws1Data.completedFrameJobs.some((j) => j.jobId === frameJobId))
  assert.ok(ws1Data.modelProfiles.some((p) => p.profileKey === 'recipe-patch-default'))
  return { ctx, fixture, editId, frameJobId, approvedFinal }
}

test(
  'CY-007 批注绑定、冲突选版、移除无残留、补丁审批应用、替换素材、撤销与权限隔离',
  { timeout: 180000 },
  async () => {
    const env = await startApiHttpTestEnvironment({
      batch: 'cy007http',
      label: 'CY-007 API',
      media: true,
      models: true,
      extraEnv: {
        HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
        OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
        OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
      },
    })
    try {
      const { ctx, fixture, editId, frameJobId, approvedFinal } = await seedAndVerifyWorkspace(env)
      const { target, template } = fixture
      const annotationId = await runAnnotationAndRemoveChecks(ctx, target, {
        editId,
        frameJobId,
        assetId: fixture.asset.asset.id,
        assetVersionId: fixture.asset.version.versionId,
        finalOutputVersionId: approvedFinal.final!.outputVersionId,
      })
      const patch1Id = await runShellAndPatchIdempotencyChecks(ctx, target, {
        editId,
        templateId: template.templateId,
        templateVersion: template.version,
        annotationId,
        modelSubmits: () =>
          env.modelsSimulator!.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
            .length,
      })
      const r2TemplateVersion = await runApplyAndConflictChecks(ctx, target, {
        editId,
        templateId: template.templateId,
        patch1Id,
        frameJobId,
      })
      await runRound2ReplaceAndUndoChecks(ctx, target, {
        editId,
        templateId: template.templateId,
        r2TemplateVersion,
        initialAssetVersionId: fixture.asset.version.versionId,
        r1FinalRenderId: approvedFinal.final!.renderId,
      })
      await runAuthzIsolationChecks(ctx, target, editId)
    } finally {
      await env.stop()
    }
  },
)
