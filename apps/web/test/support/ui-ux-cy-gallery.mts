import { expect } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../../api/test/support/bundle-fixtures.mts'
import { syntheticNarratedVideo } from '../../../api/test/support/sound-http-fixtures.mts'
import { generateReplacementPng } from './editor-web-infra.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  createProject,
  permissionApiRequest,
} from './permissions-web-api.mts'
const shared = process.env.CY_GALLERY_SHARED
export async function pack(files: ReturnType<typeof bundleFixture>) {
  if (shared)
    return {
      root: shared,
      release: '5295941241787c960bfda21909cbef098385c7247af38aebc528945dfbc8fa52',
      count: 1407,
    }
  const poster = files.asset(await generateReplacementPng(), 'poster')
  const clip = files.asset(syntheticNarratedVideo(), 'preview', 'shared', 'video/mp4')
  const items = ['OPUS-001', 'SHOWREEL-art-deco'].map((key, i) => ({
    ...bundleItem(key, [poster, clip]),
    title: i ? '装饰艺术' : '扁平矢量科普',
    kind: 'cy-style',
    payload: {
      library: i ? 'showreel' : 'opus',
      kind: 'style',
      family: '科普',
      note: '合成短片',
      coverSource: 'source',
      previewSource: i ? 'adapted' : 'native',
      referenceAllowed: !i,
    },
  }))
  return { root: files.root, release: files.release(items, 1, undefined, 'cy'), count: items.length }
}

export async function seed(base: string, release: string, count: number) {
  const email = 'gallery-user@example.test'
  const { cookie } = await createSessionAccount(base, email, '图鉴测试')
  const workspaceId = await createWorkspace(base, email, '创作室')
  await grantEntitlement(base, cookie, workspaceId, 'cy')
  const { id } = await createProject(base, cookie, workspaceId, 'cy', '短片研究')
  await createProject(base, cookie, workspaceId, 'cy', '另一工程')
  const post = (action: string, body: object) =>
    permissionApiRequest(base, '/v1/admin/bundles/' + action, { method: 'POST', body, admin: true })
  const pre = await post('preflight', { release })
  expect(pre.status, pre.text.slice(0, 250)).toBe(200)
  expect(pre.body.counts).toMatchObject({ shared: count, failed: 0 })
  const ok = await post('publish', { release, digest: pre.body.digest, targetUserId: null })
  expect(ok.status, ok.text.slice(0, 220)).toBe(201)
  return { cookie, id, workspaceId, withdraw: () => post(release + '/withdraw', {}) }
}
