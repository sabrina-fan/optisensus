import { createHash } from 'node:crypto'
import type { StudioBookDetail } from './book-studio-http-client.mts'

import assert from 'node:assert/strict'
import type { referenceContext } from './reference-http-flow.mts'
import { createSyntheticGroup, createNamedProject, projectOf } from './projects-http-flow.mts'
import { editRequest, type EditApprovalTarget } from './edit-approval-http-flow.mts'
import { projectsPath } from './permissions-http-flow.mts'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import { taskApiEnv } from './tasks-env.mts'
import { createApiClient } from './identity-http-client.mts'

export async function peerApi(t: TestContext, runtimeEnv: Record<string, string>, simulatorUrl: string) {
  const { running, port } = await startOnFreePort({
    args: [fileURLToPath(new URL('../../dist/main.js', import.meta.url))],
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: (port) => ({
      ...process.env,
      ...taskApiEnv(
        {
          runtimeEnv,
          simulatorUrl,
          extraEnv: { NODE_ENV: 'test', OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local' },
        },
        port,
      ),
    }),
    health: (port) => 'http://127.0.0.1:' + port + '/health',
    label: 'CY-008 第二移除进程',
  })
  t.after(() => running.stop())
  return createApiClient('http://127.0.0.1:' + port)
}

export async function rejectForeign(ctx: ReturnType<typeof referenceContext>, editId: string) {
  const foreign = await createSyntheticGroup(ctx, 'isolation-ic', 'ic')
  const project = await createNamedProject(ctx, foreign, '同名隔离')
  const cross = { group: foreign, project }
  const denied = await editRequest(ctx, cross, '/' + editId + '/remove', {
    method: 'POST',
    body: { confirmed: true, version: 1 },
  })
  assert.equal(denied.status, 403, denied.text)
  return cross
}

export async function readProject(ctx: ReturnType<typeof referenceContext>, target: EditApprovalTarget) {
  const { group, project } = target
  return projectOf(
    await ctx.client.request(projectsPath(group.workspaceId, group.workbench) + '/' + project.id, {
      cookie: group.account.cookie,
    }),
  )
}

// 每次快照都重签短链。移除后用新旧授权分别读取并比对内容，其他字段原样比较。
export async function studioContent(snapshot: StudioBookDetail, platform: string) {
  const copy = structuredClone(snapshot)
  async function digest(url: string | null) {
    assert.ok(url)
    assert.equal(new URL(url).origin, new URL(platform).origin)
    const response = await fetch(url, { redirect: 'error' })
    assert.equal(response.status, 200)
    const bytes = await response.arrayBuffer()
    assert.ok(bytes.byteLength)
    return createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
  }
  for (const draft of copy.drafts) {
    for (const layout of draft.layouts) {
      layout.previewUrl = await digest(layout.previewUrl)
      assert.equal(layout.previewUrl, layout.previewSha256)
    }
    for (const entry of draft.exports) {
      entry.playbackUrl = await digest(entry.playbackUrl)
      assert.equal(entry.playbackUrl, entry.sha256)
      entry.projectUrl = await digest(entry.projectUrl)
      entry.srtUrl = await digest(entry.srtUrl)
    }
  }
  return copy
}
