import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from './support/api-http-test-env.mts'
import {
  assetsPath,
  createGroupProject,
  listProjectAssets,
  requestReadGrant,
} from './support/assets-http-flow.mts'
import { completeIdempotent, readVersionRange, startResumedUpload } from './support/assets-http-scenarios.mts'
import { revokeEntitlement } from './support/permissions-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'asset', label: 'SH-001 续传和撤权' })
})

after(async () => {
  await env?.stop()
})

for (const workbench of ['ic', 'cy', 'jm'] as const) {
  test(`SH-001 ${workbench} 分片续传后完成重放仅登记一次，撤权后既不能重放旧单也不能完成在途上传`, async () => {
    const platform = env.platform
    const ctx = { ...createTestFlowContext(env), assetsPlatform: platform }
    const group = await createSyntheticGroup(ctx, `resume-${workbench}`, workbench)
    const project = await createGroupProject(ctx, group, '分片恢复')
    const scenario = { ctx, platform, group, project }
    const { ticket, bytes1, sha1 } = await startResumedUpload(scenario)
    const { asset, version1, holdsV1 } = await completeIdempotent(scenario, ticket, bytes1, sha1)
    await readVersionRange(scenario, asset, version1, bytes1)
    const pending = await startResumedUpload(scenario)
    assert.notEqual(pending.ticket.uploadId, ticket.uploadId)
    const list = await listProjectAssets(ctx, group, project)
    assert.equal(list.status, 200)
    assert.deepEqual(
      (list.body as { assets: { id: string }[] }).assets.map((item) => item.id),
      [asset.id],
    )

    const cookie = group.account.cookie
    await revokeEntitlement(ctx, cookie, group.workspaceId, workbench)
    const holds = structuredClone(platform.holdEvents)
    const grants = platform.readGrants.length
    const body = { sha256: sha1, name: '同名素材', category: 'image', purpose: 'reference' }
    for (const upload of [ticket, pending.ticket]) {
      const path = `${assetsPath(group, project.id)}/uploads/${upload.uploadId}`
      const status = await ctx.client.request(path, { cookie })
      const grant = await ctx.client.request(`${path}/grant`, { method: 'POST', cookie })
      const complete = await ctx.client.request(`${path}/complete`, { method: 'POST', cookie, body })
      for (const response of [status, grant, complete]) {
        assert.equal(response.status, 403)
        assert.deepEqual(response.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
      }
    }
    const read = await requestReadGrant(ctx, group, project, asset.id, version1.versionId)
    assert.equal(read.status, 403)
    assert.equal(platform.readGrants.length, grants)
    assert.deepEqual(platform.activeHolds(version1.versionId), holdsV1)
    assert.deepEqual(platform.holdEvents, holds)
  })
}
