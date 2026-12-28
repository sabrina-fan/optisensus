import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { readProjectZip } from '../src/editor-delivery/zip.ts'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { editorContext, requestEditor, type EditorGroup } from './support/editor-http-flow.mts'
import {
  downloadExportItem,
  exportListOf,
  exportOf,
  itemOf,
  viewerAccount,
  type ExportView,
} from './support/editor-delivery-fixtures.mts'
import { seed, checkVideo } from './support/editor-delivery-resolution.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function readDelivery(ctx: FlowContext, target: EditorGroup, view: ExportView, short: number) {
  const wide = view.snapshot.source.width > view.snapshot.source.height
  const long = short === 720 ? 1280 : 1920
  const movie = await checkVideo(ctx, target, view, wide ? long : short, wide ? short : long)
  const read = async (kind: 'subtitle' | 'project') =>
    (
      await downloadExportItem(ctx, target.group, {
        projectId: target.project.id,
        exportId: view.id,
        itemId: itemOf(view, kind).id,
      })
    ).bytes
  const captions = await read('subtitle')
  assert.equal(captions.toString(), '1\n00:00:00,500 --> 00:00:01,500\n第零版\n')
  const archive = await read('project')
  const files = readProjectZip(archive)
  assert.deepEqual(files.get('project/captions.srt'), captions)
  const paths = [...files.keys()].filter((name) => name.startsWith('project/assets/'))
  assert.equal(paths.length, 1)
  const path = paths[0]!
  assert.match(path, /^project\/assets\/source\/[^/]+\.mp4$/u)
  const bytes = files.get(path)!
  const relativePath = path.slice('project/'.length)
  const manifest: unknown = JSON.parse(files.get('project/project.json')!.toString())
  const source = view.snapshot.source.asset
  assert.partialDeepStrictEqual(manifest, {
    format: 'optisensus.editor-project',
    editable: true,
    assets: [
      {
        assetId: source.assetId,
        versionId: source.versionId,
        relativePath,
        byteSize: bytes.length,
        sha256: digest(bytes),
      },
    ],
    project: { revision: 0, exportId: view.id },
    snapshot: {
      source: { asset: { assetId: source.assetId, versionId: source.versionId, relativePath } },
      subtitles: view.snapshot.subtitles,
    },
  })
  const signatures = { video: digest(movie), subtitle: digest(captions), project: digest(archive) }
  for (const kind of ['video', 'subtitle', 'project'] as const)
    assert.equal(itemOf(view, kind).sha256, signatures[kind])
  return signatures
}

test('CY-016 横竖各两档经新 API 进程重读，三件产物、字幕与工程素材版本一致', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'cyreopen',
    label: '工程重读',
    partSizeBytes: 1024 * 1024,
  })
  t.after(() => env.stop())
  const ctx = editorContext(env)
  const deliveries = []
  for (const shape of [
    { width: 426, height: 240 },
    { width: 240, height: 426 },
  ]) {
    const target = await seed(ctx, shape)
    const viewer = await viewerAccount(ctx, target.group, 'viewer' + shape.width)
    for (const short of [720, 1080]) {
      const body = { resolution: short + 'p', revision: 0 }
      const view = exportOf(
        await requestEditor(ctx, target.group, target.project.id, '/exports', { method: 'POST', body }),
        201,
      )
      const signatures = await readDelivery(ctx, target, view, short)
      deliveries.push({ target, viewer, view, short, body, signatures })
    }
  }
  await env.restart()
  const next = editorContext(env)
  for (const { target, viewer, view, short, body, signatures } of deliveries) {
    const { project, group } = target
    const denied = await requestEditor(next, group, project.id, '/exports', {
      method: 'POST',
      body,
      cookie: viewer.cookie,
    })
    assert.equal(denied.status, 403)
    const history = exportListOf(await requestEditor(next, group, project.id, '/exports'))
    assert.equal(history.length, 2)
    const saved = history.find((entry) => entry.id === view.id)!
    assert.deepEqual(saved.items, view.items)
    assert.deepEqual(saved.snapshot, view.snapshot)
    assert.deepEqual(await readDelivery(next, target, saved, short), signatures)
    t.diagnostic(
      JSON.stringify({ width: view.snapshot.source.width, short, revision: view.revision, signatures }),
    )
  }
})
