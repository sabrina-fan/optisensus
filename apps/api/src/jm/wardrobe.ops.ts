import { randomUUID } from 'node:crypto'
import { JmError } from './errors.js'
import { callerOf, requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { assertReadGrantResponse } from './read-grant.js'
import { planFirstSegmentWardrobe, type CropRegion } from './reference-policy.js'
import { readGrantView, type JmReadGrantView } from './views.js'
import {
  cachedWardrobeResult,
  extractWardrobeMedia,
  loadWardrobeTask,
  noUsedWardrobeResult,
  resolveWardrobeCache,
  storeNewWardrobeExtraction,
} from './wardrobe-extract-flow.js'
import { latestWardrobeRecordForGrant, wardrobeRecordScopeMatches } from './wardrobe-extract-support.js'

export async function extractWardrobe(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: { expectedVersion: number; crop: CropRegion | null },
): Promise<Record<string, unknown>> {
  const { task, source, regionResult } = await loadWardrobeTask(deps, context, taskId, input)
  const cache = await resolveWardrobeCache(deps, context, source, regionResult)
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  const extractionId = cache.cached?.id ?? `jmwe_${randomUUID()}`
  const plan = planFirstSegmentWardrobe({
    segments: task.segments,
    extractionId,
    sourceSha256: source.sha256,
    platformVersionId: cache.cached?.platformVersionId ?? 'pending',
    now: nowIso,
  })
  if (plan.usedIndexes.length === 0) {
    return noUsedWardrobeResult({ deps, context, task, source, cached: cache.cached, plan })
  }
  if (cache.cached !== null) {
    return cachedWardrobeResult({
      deps,
      context,
      task,
      expectedVersion: input.expectedVersion,
      plan,
      source,
      cached: cache.cached,
      nowDate,
    })
  }
  const media = await extractWardrobeMedia({ deps, context, source, regionResult })
  return storeNewWardrobeExtraction({
    deps,
    context,
    task,
    expectedVersion: input.expectedVersion,
    source,
    regionResult,
    cache,
    extractionId,
    media,
    nowDate,
    nowIso,
  })
}

export async function issueWardrobeReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const record = await latestWardrobeRecordForGrant(deps, task, context)
  if (record === null || !wardrobeRecordScopeMatches(record, context.scope)) {
    throw new JmError('JM_REFERENCE_NOT_FOUND', '首段上衣参考图尚未提取')
  }
  const versionId = record.platformVersionId
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, purpose)
  assertReadGrantResponse({ grant, versionId, purpose, code: 'jm_wardrobe_grant_mismatch' })
  return readGrantView(grant, purpose)
}
