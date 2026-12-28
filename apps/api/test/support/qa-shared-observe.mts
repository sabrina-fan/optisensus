import assert from 'node:assert/strict'
import { getAssetDetail } from './assets-http-flow.mts'
import { listCanvases, openCanvas } from './canvas-http-client.mts'
import {
  archiveViewOf,
  assertManifestConsistent,
  getArchive,
  fetchGrant,
  issueDownloadGrant,
  sha256Hex,
} from './delivery-http-flow.mts'
import { assertUnchanged } from './qa-shared-compare.mts'
import { cyState } from './qa-shared-cy.mts'
import { narrationState } from './qa-shared-jm.mts'
import {
  listArchivesOf,
  listAssetViews,
  listProjectsOf,
  readProject,
  type SharedWorkspace,
  type Workbench,
} from './qa-shared-shared-setup.mts'

async function archives(ws: SharedWorkspace, key: Workbench) {
  const args = [ws.ctx, ws.groups[key], ws.projects[key]] as const
  const rows = await listArchivesOf(ws, key)
  return Promise.all(
    rows.map(async (row) => {
      const archive = archiveViewOf(await getArchive(...args, row.id), 200)
      assertManifestConsistent(archive)
      const downloads = await Promise.all(
        archive.items.map(async (item) => {
          const { grant } = await issueDownloadGrant(...args, row.id, item.id)
          const result = await fetchGrant(grant)
          assert.equal(result.status, 200)
          assert.equal(result.bytes.length, item.byteSize)
          const digest = sha256Hex(result.bytes)
          assert.equal(digest, item.sha256)
          return digest
        }),
      )
      return { row, archive, downloads }
    }),
  )
}

async function objects(ws: SharedWorkspace, key: Workbench) {
  if (key === 'cy') return cyState(ws)
  if (key === 'jm') return narrationState(ws)
  const group = ws.groups.ic
  const all = await listCanvases(ws.ctx, group, { includeDeleted: true })
  const active = await listCanvases(ws.ctx, group)
  return { all, active: await Promise.all(active.map((row) => openCanvas(ws.ctx, group, row.id))) }
}

async function capture(ws: SharedWorkspace, key: Workbench) {
  if (!ws.projects[key]) return { key, list: await listProjectsOf(ws, key) }
  const rows = await listAssetViews(ws, key)
  const assets = await Promise.all(
    rows.map(async (asset) => {
      const detail = await getAssetDetail(ws.ctx, ws.groups[key], ws.projects[key], asset.id)
      assert.equal(detail.status, 200, detail.text)
      assert.match(asset.currentVersion?.sha256 ?? '', /^[0-9a-f]{64}$/u)
      const { asset: full } = detail.body as { asset: { versions: { sha256: string; versionId: string }[] } }
      assert.equal(full.versions.length, asset.versionCount)
      for (const version of full.versions) assert.match(version.sha256, /^[0-9a-f]{64}$/u)
      return { asset, detail: detail.body }
    }),
  )
  return {
    key,
    project: await readProject(ws, key),
    list: await listProjectsOf(ws, key),
    assets,
    objects: await objects(ws, key),
    archives: await archives(ws, key),
  }
}

// 观察客户端只用于被测请求。取证使用原客户端，避免签发下载授权递归触发比较。
export function observeWrites(ws: SharedWorkspace): SharedWorkspace {
  const { ctx } = ws
  const keys = ['ic', 'cy', 'jm'] as const
  async function checked<T extends { status: number }>(
    owner: Workbench,
    label: string,
    run: () => Promise<T>,
  ) {
    const peers = keys.filter((k) => k !== owner)
    const before = await Promise.all(peers.map((k) => capture(ws, k)))
    const result = await run()
    for (const prior of before)
      assertUnchanged(prior, await capture(ws, prior.key), label + ' 改变了 ' + prior.key)
    console.log('S1', owner, label, result.status, peers.join('+'))
    return result
  }
  const client: typeof ctx.client = {
    ...ctx.client,
    async request(path, options) {
      const method = options?.method ?? 'GET'
      const send = () => ctx.client.request(path, options)
      if (method === 'GET' && !path.endsWith('/edit-script') && !path.endsWith('/download')) return send()
      const owner = keys.find((key) => path.includes('/workbenches/' + key + '/'))
      assert.ok(owner, path)
      return checked(owner, method + ' ' + path.split('/').at(-1), send)
    },
  }
  return {
    ...ws,
    ctx: { ...ctx, client },
    download: (owner, grant) => checked(owner, 'GET delivery', () => fetchGrant(grant)),
  }
}
