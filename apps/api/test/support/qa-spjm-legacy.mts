import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'

export async function seedLegacyReview(
  env: ApiHttpTestEnvironment,
  owner: { workspaceId: string; namespace: string; projectId: string; ownerUserId: string },
  taskId: string,
  interrupted = false,
) {
  const { connectJmStore } = (await import(
    new URL('../../dist/jm-store.js', import.meta.url).href
  )) as typeof import('../../src/jm-store.ts')
  const urls = env.space.runtimeEnv
  const store = await connectJmStore(urls.OPTISENSUS_JM_DATABASE_URL!, urls.OPTISENSUS_ASSETS_DATABASE_URL!)
  const scope = {
    workspaceId: owner.workspaceId,
    ownerNamespace: owner.namespace,
    projectId: owner.projectId,
    workbench: 'jm' as const,
  }
  try {
    const version = (await store.segmentVersionsForTask(taskId, scope)).find((v) => v.isActive)
    assert.ok(version)
    const id = 'jmrv_' + randomUUID()
    await store.beginSegmentReview({
      scope,
      taskId,
      id,
      segmentIndex: 0,
      versionId: version.id,
      profileKey: 'speech-primary',
      analysisProfileKey: 'speech-analysis-primary',
      modelParameters: { language: 'zh' },
      analysisParameters: {},
      reviewTrigger: 'manual',
      createdByUserId: owner.ownerUserId,
      now: new Date(),
    })
    if (interrupted) return id
    await store.completeSegmentReview({
      scope,
      taskId,
      id,
      status: 'review',
      check: { status: 'review', reasons: ['历史回执缺失'] },
      platformTranscriptionId: null,
      platformAnalysisId: null,
      now: new Date(),
    })
    return id
  } finally {
    await store.disconnect()
  }
}
