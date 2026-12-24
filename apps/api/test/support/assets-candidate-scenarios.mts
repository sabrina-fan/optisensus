import assert from 'node:assert/strict'
import {
  assertNoAssetLeak,
  assetsPath,
  getAssetDetail,
  sha256Hex,
  syntheticPng,
  uploadNewAsset,
} from './assets-http-flow.mts'
import { createGroupProject } from './assets-http-flow.mts'
import { forbiddenTexts, type AssetScenario, type UploadedAsset } from './assets-http-scenarios.mts'
import { createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'

export type CandidateScenario = {
  s: AssetScenario
  groupA: SyntheticGroup
  groupB: SyntheticGroup
  firstA: UploadedAsset
  foreign: UploadedAsset
  oldHold: string
  holdEventsBefore: number
}

export async function prepareCandidateScenario(base: AssetScenario): Promise<CandidateScenario> {
  const ctx = base.ctx
  const platform = base.platform
  const groupA = await createSyntheticGroup(ctx, 'assets-cand-a', 'ic')
  const projectA = await createGroupProject(ctx, groupA, '候选项目甲')
  const firstA = await uploadNewAsset(ctx, groupA, projectA, {
    fileName: '旧引用.png',
    bytes: syntheticPng(11),
    name: '旧引用',
    category: 'image',
    purpose: 'reference',
  })
  const groupB = await createSyntheticGroup(ctx, 'assets-cand-b', 'cy')
  const projectB = await createGroupProject(ctx, groupB, '候选项目乙')
  const foreign = await uploadNewAsset(ctx, groupB, projectB, {
    fileName: '越权候选.png',
    bytes: syntheticPng(12),
    name: '越权候选名称',
    category: 'image',
    purpose: 'reference',
  })
  const oldHold = platform.activeHolds(firstA.version.versionId).find((holder) => holder.startsWith('ref:'))
  assert.ok(oldHold)
  return {
    s: { ctx, platform, group: groupA, project: projectA },
    groupA,
    groupB,
    firstA,
    foreign,
    oldHold,
    holdEventsBefore: platform.holdEvents.length,
  }
}

export async function assertForeignAndMissingRejected(
  sc: CandidateScenario,
): Promise<{ genericBody: unknown }> {
  const { s, groupA, groupB, firstA, foreign } = sc
  const foreignAttempt = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: { candidateVersionId: foreign.version.versionId },
    },
  )
  assert.equal(foreignAttempt.status, 403)
  assert.deepEqual(foreignAttempt.body, {
    code: 'ASSET_CANDIDATE_FORBIDDEN',
    message: '候选素材不存在、未登记或无权使用',
  })
  assertNoAssetLeak(foreignAttempt, [
    ...forbiddenTexts(groupA),
    ...forbiddenTexts(groupB),
    foreign.asset.id,
    foreign.version.versionId,
    foreign.version.sha256,
    '越权候选名称',
  ])
  const missingAttempt = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: { candidateVersionId: 'av_missing_candidate_000000' },
    },
  )
  assert.equal(missingAttempt.status, 403)
  assert.deepEqual(missingAttempt.body, foreignAttempt.body)
  assert.equal(missingAttempt.text, foreignAttempt.text)
  return { genericBody: foreignAttempt.body }
}

export async function assertUnregisteredRejected(sc: CandidateScenario, genericBody: unknown): Promise<void> {
  const { s, groupA, firstA, oldHold } = sc
  const unregisteredBytes = syntheticPng(13)
  const unregisteredId = s.platform.seedUnregisteredVersion({
    ownerNamespace: groupA.namespace,
    bytes: unregisteredBytes,
    contentType: 'image/png',
    fileName: '未登记上传.png',
  })
  const versionAttempt = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: { candidateVersionId: unregisteredId },
    },
  )
  assert.equal(versionAttempt.status, 403)
  assert.deepEqual(versionAttempt.body, genericBody)
  assert.ok(!versionAttempt.text.includes(unregisteredId))
  const digestAttempt = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: { candidateSha256: sha256Hex(unregisteredBytes) },
    },
  )
  assert.equal(digestAttempt.status, 403)
  assert.deepEqual(digestAttempt.body, genericBody)
  assert.equal(s.platform.holdEvents.length, sc.holdEventsBefore)
  const stillOld = await getAssetDetail(s.ctx, s.group, s.project, firstA.asset.id)
  assert.equal(
    (stillOld.body as { asset: { reference: { versionId: string } } }).asset.reference.versionId,
    firstA.version.versionId,
  )
  assert.ok(s.platform.isHeld(firstA.version.versionId, oldHold))
}

export async function assertReplaceConflictCompensates(sc: CandidateScenario): Promise<UploadedAsset> {
  const { s, groupA, firstA, oldHold } = sc
  const candidate = await uploadNewAsset(s.ctx, groupA, s.project, {
    fileName: '新候选.png',
    bytes: syntheticPng(14),
    name: '新候选',
    category: 'image',
    purpose: 'reference',
  })
  const failedReplace = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: {
        candidateVersionId: candidate.version.versionId,
        expectedCurrentVersionId: 'av_stale_expectation',
      },
    },
  )
  assert.equal(failedReplace.status, 409)
  assert.deepEqual(failedReplace.body, {
    code: 'ASSET_REPLACE_CONFLICT',
    message: '素材引用已变化，请刷新后重试',
  })
  assertNoAssetLeak(failedReplace, forbiddenTexts(groupA))
  assert.ok(s.platform.isHeld(firstA.version.versionId, oldHold))
  assert.ok(!s.platform.isHeld(candidate.version.versionId, oldHold))
  const events = s.platform.holdEvents.filter(
    (event) => event.versionId === candidate.version.versionId && event.holderId === oldHold,
  )
  assert.ok(events.some((event) => event.action === 'acquire' && event.outcome === 'active'))
  assert.ok(events.some((event) => event.action === 'release' && event.outcome === 'released'))
  const stillOld = await getAssetDetail(s.ctx, s.group, s.project, firstA.asset.id)
  assert.equal(
    (stillOld.body as { asset: { reference: { versionId: string } } }).asset.reference.versionId,
    firstA.version.versionId,
  )
  return candidate
}

export async function assertPendingDeleteRejected(
  sc: CandidateScenario,
  candidate: UploadedAsset,
): Promise<void> {
  const { s, groupA, firstA, oldHold } = sc
  s.platform.markPendingDelete(candidate.version.versionId)
  const unavailable = await s.ctx.client.request(
    `${assetsPath(groupA, s.project.id)}/${firstA.asset.id}/replace`,
    {
      method: 'POST',
      cookie: groupA.account.cookie,
      body: { candidateVersionId: candidate.version.versionId },
    },
  )
  assert.equal(unavailable.status, 409)
  const body = unavailable.body as { code: string; message: string }
  assert.equal(body.code, 'ASSET_VERSION_UNAVAILABLE')
  assert.match(body.message, /重新选择或上传/u)
  assertNoAssetLeak(unavailable, forbiddenTexts(groupA))
  assert.ok(s.platform.isHeld(firstA.version.versionId, oldHold))
  const stillOld = await getAssetDetail(s.ctx, s.group, s.project, firstA.asset.id)
  assert.equal(
    (stillOld.body as { asset: { reference: { versionId: string } } }).asset.reference.versionId,
    firstA.version.versionId,
  )
}

export async function assertTamperedRejected(sc: CandidateScenario): Promise<void> {
  const { s, groupA, groupB } = sc
  const tampered = await s.ctx.client.request(`${assetsPath(groupA, s.project.id)}/uploads`, {
    method: 'POST',
    cookie: groupA.account.cookie,
    body: {
      fileName: 'x.png',
      contentType: 'image/png',
      byteSize: 10,
      ownerNamespace: groupB.namespace,
    },
  })
  assert.equal(tampered.status, 400)
  assert.deepEqual(tampered.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
  assertNoAssetLeak(tampered, [...forbiddenTexts(groupA), groupB.namespace])
}
